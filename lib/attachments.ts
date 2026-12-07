const mediaTypes = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  docx: "text/plain",
  pptx: "text/plain",
} as const;

export type AttachmentType = (typeof mediaTypes)[keyof typeof mediaTypes];
export type ChatAttachment = { id: string; name: string; size: number };
export type PreparedAttachment = { info: ChatAttachment; data: Blob };

export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 4_000_000;
export const MAX_REQUEST_BYTES = 4_350_000;
export const ATTACHMENT_ACCEPT = Object.keys(mediaTypes).map((ext) => "." + ext).join(",");

export function attachmentType(name: string): AttachmentType | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return undefined;
  const ext = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(mediaTypes, ext) ? mediaTypes[ext as keyof typeof mediaTypes] : undefined;
}

export function attachmentLimit(attachments: ChatAttachment[]) {
  if (attachments.length > MAX_ATTACHMENTS) return "대화 하나에 파일을 최대 5개까지 첨부할 수 있습니다.";
  if (attachments.reduce((sum, a) => sum + a.size, 0) > MAX_ATTACHMENT_BYTES) {
    return "대화 하나에 보낼 수 있는 첨부 내용은 총 4MB까지입니다.";
  }
}

export async function prepareAttachment(file: File, id: string): Promise<PreparedAttachment> {
  if (/\.(doc|ppt)$/i.test(file.name)) throw new Error("DOCX, PPTX 또는 PDF로 저장한 뒤 첨부해 주세요.");
  const type = attachmentType(file.name);
  if (!type) throw new Error("PDF, JPG, PNG, WebP, GIF, DOCX, PPTX 파일을 첨부할 수 있습니다.");
  if (file.size === 0) throw new Error("빈 파일입니다.");
  if (file.size > (type === "text/plain" ? 20_000_000 : MAX_ATTACHMENT_BYTES)) {
    throw new Error(type === "text/plain" ? "20MB 이하의 문서를 첨부해 주세요." : "4MB 이하의 파일을 첨부해 주세요.");
  }

  let data: Blob = file.slice(0, file.size, type);
  if (type === "text/plain") {
    const { extractOfficeText } = await import("./office-text");
    data = new Blob([await extractOfficeText(file)], { type });
  }
  return { info: { id, name: file.name, size: data.size }, data };
}
