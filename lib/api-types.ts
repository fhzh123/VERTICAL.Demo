export type ChatAgent = "law" | "proposal";
export type ApiAgent = ChatAgent | "finance";

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "SESSION_NOT_FOUND"
  | "RUN_NOT_FOUND"
  | "RUN_IN_PROGRESS"
  | "SESSION_LIMIT"
  | "TURN_LIMIT"
  | "INVALID_INPUT"
  | "INVALID_FILE"
  | "AGENT_UNAVAILABLE"
  | "TOO_MANY_ATTEMPTS"
  | "AGENT_OFFLINE";

export interface ApiErrorResponse {
  error: { code: ApiErrorCode; message: string };
}

export interface ApiUser {
  email: string;
  displayName: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  user: ApiUser;
}

export type MeResponse =
  | { user: null }
  | { user: ApiUser; usage: { sessions: number; maxSessions: 10 } };

export interface SessionSummary {
  id: string;
  agent: ChatAgent;
  title: string;
  turnCount: number;
  updatedAt: string;
}

export interface Attachment {
  path: string;
  name: string;
  size: number;
  type: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  attachment: Attachment | null;
  createdAt: string;
}

export type RunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type RunStage = "planning" | "collecting" | "writing";

export interface RunResponse {
  status: RunStatus;
  stage: RunStage | null;
  startedAt: string | null;
  errorCode: string | null;
  message?: ChatMessage;
}

export interface SessionListResponse {
  sessions: SessionSummary[];
}

export interface SessionDetailResponse {
  session: SessionSummary;
  messages: ChatMessage[];
  latestRun: (Omit<RunResponse, "message"> & { id: string }) | null;
}

export interface UploadRequest extends Omit<Attachment, "path"> {
  agent: ApiAgent;
}

export interface UploadResponse {
  path: string;
  signedUrl: string;
  token: string;
}

export interface ChatRequest {
  agent: ApiAgent;
  sessionId?: string;
  content: string;
  attachment?: Attachment;
  clientRequestId: string;
}

export interface ChatResponse {
  sessionId: string;
  runId: string;
  turnCount: number;
}
