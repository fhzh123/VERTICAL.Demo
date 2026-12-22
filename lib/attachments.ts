import type { AgentAttachment } from "./agents";

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".txt": "text/plain",
};

function extension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/** 브라우저가 .md의 종류를 비워 두는 일이 많아 확장자로 정합니다. */
export function uploadType(name: string) {
  return TYPES[extension(name)] ?? "application/octet-stream";
}

/** 받을 수 없는 파일이면 이유를 돌려줍니다. 내용은 서버가 다시 확인합니다. */
export function rejectReason(rule: AgentAttachment, files: { name: string; size: number }[]) {
  if (files.length > 1) return "파일은 질문마다 1개만 첨부할 수 있습니다.";
  const [file] = files;
  if (!rule.extensions.includes(extension(file.name))) return rule.rejectHint;
  if (file.size === 0) return "빈 파일입니다. 내용을 확인하고 다시 골라 주세요.";
  if (file.size > rule.maxBytes) return `${rule.maxBytes / 1024 / 1024}MB 이하의 파일을 첨부해 주세요.`;
}
