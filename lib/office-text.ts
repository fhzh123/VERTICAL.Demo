import { unzipSync } from "fflate";

const maxXmlBytes = 4_000_000;
const maxTextLength = 160_000;

function xmlPart(bytes: Uint8Array | undefined) {
  if (!bytes) throw new Error("문서 본문을 찾을 수 없습니다.");
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le"
    : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  const source = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error("문서의 XML 형식을 읽을 수 없습니다.");
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("문서의 XML 형식을 읽을 수 없습니다.");
  return doc;
}

function paragraphs(doc: XMLDocument) {
  return Array.from(doc.getElementsByTagNameNS("*", "p"), (p) => {
    return Array.from(p.getElementsByTagNameNS("*", "t"), (part) => part.textContent ?? "").join("");
  }).filter((text) => text.trim()).join("\n");
}

const slidePattern = /^ppt\/slides\/slide\d+\.xml$/;

function slidePaths(parts: Record<string, Uint8Array>) {
  const presentation = xmlPart(parts["ppt/presentation.xml"]);
  const rels = xmlPart(parts["ppt/_rels/presentation.xml.rels"]);
  const paths = new Map<string, string>();
  for (const relation of Array.from(rels.getElementsByTagNameNS("*", "Relationship"))) {
    const target = relation.getAttribute("Target") ?? "";
    const path = target.startsWith("/") ? target.slice(1) : "ppt/" + target;
    const id = relation.getAttribute("Id");
    if (id && slidePattern.test(path)) paths.set(id, path);
  }

  return Array.from(presentation.getElementsByTagNameNS("*", "sldId"), (slide) => {
    const id = Array.from(slide.attributes).find((attr) => attr.localName === "id" && attr.namespaceURI);
    const path = id && paths.get(id.value);
    if (!path) throw new Error("프레젠테이션의 슬라이드를 읽을 수 없습니다.");
    return path;
  });
}

export async function extractOfficeText(file: File) {
  const word = /\.docx$/i.test(file.name);
  const archive = new Uint8Array(await file.arrayBuffer());
  let xmlBytes = 0;
  let count = 0;
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(archive, {
      filter: ({ name, originalSize }) => {
        const needed = word ? name === "word/document.xml" :
          slidePattern.test(name) || name === "ppt/presentation.xml" || name === "ppt/_rels/presentation.xml.rels";
        if (!needed) return false;
        xmlBytes += originalSize;
        count += 1;
        if (xmlBytes > maxXmlBytes || count > 302) throw new Error("too large");
        return true;
      },
    });
  } catch {
    throw new Error("문서가 손상되었거나 읽을 수 있는 용량을 초과했습니다.");
  }

  let text: string;
  if (word) {
    text = paragraphs(xmlPart(parts["word/document.xml"]));
  } else {
    const slides = slidePaths(parts).map((path) => paragraphs(xmlPart(parts[path])));
    text = slides.map((body, index) => body && `[슬라이드 ${index + 1}]\n${body}`).filter(Boolean).join("\n\n");
  }
  if (!text.trim()) throw new Error("읽을 수 있는 본문 텍스트가 없습니다. 이미지가 들어 있다면 PDF로 첨부해 주세요.");
  if (text.length > maxTextLength) throw new Error("본문이 너무 깁니다. 필요한 부분을 나누어 첨부해 주세요.");
  return text;
}
