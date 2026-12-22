import "server-only";
import type { Attachment, ChatAgent } from "../api-types";
import { ApiError, object } from "./http";

const mebibyte = 1024 * 1024;
const fileTypes = {
  pdf: { maxSize: 20 * mebibyte, mime: "application/pdf", accepted: ["application/pdf"] },
  md: { maxSize: 5 * mebibyte, mime: "text/markdown", accepted: ["text/markdown", "text/x-markdown", "text/plain"] },
  txt: { maxSize: 5 * mebibyte, mime: "text/plain", accepted: ["text/plain"] },
};

export function ownedFileExtension(path: string, userId: string) {
  const [owner, file, extra] = path.split("/");
  if (owner !== userId || extra !== undefined) return undefined;
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|md|txt)$/.exec(file ?? "")?.[1];
}

export function uploadMetadata(agent: ChatAgent, input: Record<string, unknown>) {
  const { name, size, type } = input;
  if (typeof name !== "string" || name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(name)) {
    throw new ApiError("INVALID_FILE");
  }
  const extension = name.match(/.+\.(pdf|md|txt)$/i)?.[1].toLowerCase();
  if (extension !== "pdf" && extension !== "md" && extension !== "txt") {
    throw new ApiError("INVALID_FILE", "제안서는 PDF, 법률은 md 또는 txt 파일만 첨부할 수 있습니다.");
  }
  if ((agent === "proposal") !== (extension === "pdf")) {
    throw new ApiError("INVALID_FILE", agent === "proposal"
      ? "제안서는 PDF 파일만 첨부할 수 있습니다."
      : "법률은 md 또는 txt 파일만 첨부할 수 있습니다.");
  }

  const { maxSize, mime, accepted } = fileTypes[extension];
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > maxSize) {
    throw new ApiError("INVALID_FILE", `첨부 파일은 ${maxSize / mebibyte}MB 이하여야 합니다.`);
  }
  if (typeof type !== "string" || (type && type !== "application/octet-stream" && !accepted.includes(type))) {
    throw new ApiError("INVALID_FILE");
  }
  return { name, size, type: mime, extension };
}

function isPdf(bytes: Uint8Array) {
  const decoder = new TextDecoder("latin1");
  if (!/^%PDF-(?:1\.[0-7]|2\.0)(?:\r|\n)/.test(decoder.decode(bytes.subarray(0, 10)))) return false;

  const footer = decoder.decode(bytes.subarray(-1024));
  const match = footer.match(/startxref\s+(\d+)\s+%%EOF[\x00\t\n\f\r ]*$/);
  if (!match) return false;
  const offset = Number(match[1]);
  if (!Number.isSafeInteger(offset) || offset < 9 || offset >= bytes.length) return false;
  // The offset points to a classic xref table or an xref stream object.
  return /^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(decoder.decode(bytes.subarray(offset, offset + 64)));
}

function legacyText(bytes: Uint8Array) {
  // Node's EUC-KR decoder does not recognize the extra CP949 Hangul pairs.
  // Replace known extension pairs only in the copy used for validation.
  const standardBytes = bytes.slice();
  for (let index = 0; index < bytes.length; index++) {
    const lead = bytes[index];
    if (lead < 0x80) continue;
    const trail = bytes[index + 1];
    const alpha = (trail >= 0x41 && trail <= 0x5a) || (trail >= 0x61 && trail <= 0x7a);
    const extension = (lead >= 0x81 && lead <= 0xa0 && (alpha || (trail >= 0x81 && trail <= 0xfe))) ||
      (lead >= 0xa1 && lead <= 0xc5 && (alpha || (trail >= 0x81 && trail <= 0xa0))) ||
      (lead === 0xc6 && trail >= 0x41 && trail <= 0x52);
    if (extension) {
      standardBytes[index] = 0x41;
      standardBytes[index + 1] = 0x41;
    } else if (!(lead >= 0xa1 && lead <= 0xfe && trail >= 0xa1 && trail <= 0xfe)) {
      return "";
    }
    index++;
  }
  return new TextDecoder("euc-kr", { fatal: true }).decode(standardBytes);
}

function isText(bytes: Uint8Array) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      text = legacyText(bytes);
    } catch {
      return false;
    }
  }
  return Boolean(text.trim()) && !/[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f]/.test(text);
}

type AttachmentSource = {
  userId: string;
  downloadAttachment(path: string, expectedSize: number): Promise<ReadableStream<Uint8Array>>;
};

export async function verifiedAttachment(
  agent: ChatAgent,
  input: unknown,
  source: AttachmentSource,
): Promise<Attachment> {
  if (!object(input) || typeof input.path !== "string") throw new ApiError("INVALID_FILE");
  const { path } = input;
  const { extension, ...metadata } = uploadMetadata(agent, input);

  if (ownedFileExtension(path, source.userId) !== extension) {
    throw new ApiError("INVALID_FILE");
  }

  const stream = await source.downloadAttachment(path, metadata.size);
  const reader = stream.getReader();
  const bytes = new Uint8Array(metadata.size);
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > bytes.length) {
        await reader.cancel();
        throw new ApiError("INVALID_FILE");
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== bytes.length || !(extension === "pdf" ? isPdf(bytes) : isText(bytes))) {
    throw new ApiError("INVALID_FILE", extension === "pdf"
      ? "읽을 수 있는 PDF 파일을 첨부해 주세요."
      : "UTF-8 또는 CP949로 저장한 md·txt 파일을 첨부해 주세요.");
  }
  return { path, ...metadata };
}
