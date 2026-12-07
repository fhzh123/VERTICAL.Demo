import { attachmentLimit, attachmentType, MAX_REQUEST_BYTES, type ChatAttachment } from "@/lib/attachments";

type ContentBlock =
  | { type: "text"; text: string }
  | { type: "document"; title: string; source: { type: "text"; media_type: "text/plain"; data: string } }
  | { type: "document"; title: string; source: { type: "base64"; media_type: "application/pdf"; data: string } }
  | { type: "image"; source: { type: "base64"; media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; data: string } };

type IncomingMessage = {
  role: "user" | "assistant";
  content: string;
  attachments?: ChatAttachment[];
};

export class ChatInputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

function invalidRequest(): never {
  throw new ChatInputError("요청 형식이 올바르지 않습니다.");
}

export async function readChatRequest(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_REQUEST_BYTES) {
    throw new ChatInputError("보낼 내용이 너무 큽니다. 파일을 줄이거나 새 대화에서 보내 주세요.", 413);
  }

  const multipart = req.headers.get("content-type")?.startsWith("multipart/form-data");
  let form: FormData | undefined;
  let body: { agent?: unknown; model?: unknown; messages?: unknown };
  try {
    if (multipart) {
      form = await req.formData();
      const raw = form.get("payload");
      if (typeof raw !== "string") return invalidRequest();
      body = JSON.parse(raw);
    } else {
      body = await req.json();
    }
  } catch {
    return invalidRequest();
  }

  if (!body || typeof body.agent !== "string" || !Array.isArray(body.messages)) return invalidRequest();

  const files = new Map<string, File>();
  const info: ChatAttachment[] = [];
  const history: IncomingMessage[] = [];
  for (const message of body.messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant") || typeof message.content !== "string") {
      return invalidRequest();
    }
    if (message.attachments !== undefined && (!Array.isArray(message.attachments) || message.role !== "user")) {
      return invalidRequest();
    }
    for (const item of message.attachments ?? []) {
      if (!item || typeof item.id !== "string" || !/^[a-z0-9-]{1,80}$/i.test(item.id) || files.has(item.id) ||
          typeof item.name !== "string" || item.name.length === 0 || item.name.length > 255) return invalidRequest();
      const type = attachmentType(item.name);
      const file = form?.get("attachment-" + item.id);
      if (!type || !(file instanceof File) || file.size === 0 || file.type !== type) {
        throw new ChatInputError("읽을 수 없는 첨부 파일입니다. 다시 첨부해 주세요.");
      }
      if (type === "text/plain" && file.size > 640_000) {
        throw new ChatInputError("첨부 문서의 본문이 너무 깁니다.");
      }
      files.set(item.id, file);
      info.push({ id: item.id, name: item.name, size: file.size });
    }
    if (message.content.trim() || message.attachments?.length) history.push(message);
  }
  const limit = attachmentLimit(info);
  if (limit) throw new ChatInputError(limit, 413);
  if (history.at(-1)?.role !== "user") throw new ChatInputError("보낼 메시지가 없습니다.");

  const messages = await Promise.all(history.map(async ({ role, content, attachments }) => {
    if (!attachments?.length) return { role, content };
    const blocks: ContentBlock[] = [];
    for (const item of attachments) {
      const file = files.get(item.id)!;
      const type = attachmentType(item.name)!;
      if (type === "text/plain") {
        const data = (await file.text()).trim();
        if (!data) throw new ChatInputError("읽을 수 있는 본문 텍스트가 없습니다.");
        blocks.push({ type: "document", title: item.name, source: { type: "text", media_type: type, data } });
      } else {
        const data = Buffer.from(await file.arrayBuffer()).toString("base64");
        if (type === "application/pdf") {
          blocks.push({ type: "document", title: item.name, source: { type: "base64", media_type: type, data } });
        } else {
          blocks.push({ type: "text", text: "첨부 이미지 파일명: " + item.name });
          blocks.push({ type: "image", source: { type: "base64", media_type: type, data } });
        }
      }
    }
    if (content.trim()) blocks.push({ type: "text", text: content });
    return { role, content: blocks };
  }));

  return { agent: body.agent, model: body.model, messages };
}
