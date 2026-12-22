import { api, ApiError } from "./api-client";
import type { Attachment, ChatAgent, UploadRequest, UploadResponse } from "./api-types";
import { uploadType } from "./attachments";

/** 서명 주소를 받아 파일을 저장소로 바로 올립니다. 파일은 웹 서버를 거치지 않습니다. */
export async function uploadAttachment(agent: ChatAgent, file: File, signal: AbortSignal): Promise<Attachment> {
  const info = { name: file.name, size: file.size, type: uploadType(file.name) };
  const { path, signedUrl } = await api<UploadResponse>("/api/uploads", {
    method: "POST",
    body: { agent, ...info } satisfies UploadRequest,
    signal,
  });
  let res: Response;
  try {
    res = await fetch(signedUrl, {
      method: "PUT",
      headers: { "Content-Type": info.type, "x-upsert": "false" },
      body: file,
      signal,
    });
  } catch (err) {
    if (signal.aborted) throw err;
    throw new ApiError("NETWORK", 0);
  }
  if (!res.ok) throw new ApiError("UNKNOWN", res.status, "파일을 올리지 못했습니다. 다시 보내 주세요.");
  return { path, ...info };
}
