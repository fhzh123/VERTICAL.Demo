// 웹 대화를 셀동이 Agent API에 전달하는 프로세스. Agent API에 접속할 수 있는 컴퓨터에서 켜 둡니다.
import { hostname } from "node:os";
import { AgentApi } from "./agent-api";
import { Store } from "./store";
import { Worker } from "./worker";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`${name} 환경 변수를 넣어 주세요.`);
    process.exit(1);
  }
  return value;
}

const concurrency = Number(process.env.ADAPTER_CONCURRENCY ?? 2);
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error("ADAPTER_CONCURRENCY는 1 이상의 정수입니다.");
  process.exit(1);
}

const store = new Store(
  process.env.SUPABASE_URL?.trim() || required("NEXT_PUBLIC_SUPABASE_URL"),
  required("SUPABASE_SECRET_KEY"),
  process.env.ADAPTER_WORKER_ID?.trim() || hostname(),
);
const api = new AgentApi(required("AGENT_API_URL").replace(/\/+$/, ""), required("AGENT_API_TOKEN"));

const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log("하던 작업을 마치고 끝냅니다.");
    stop.abort();
  });
}

await new Worker(store, api, concurrency, (message) => console.log(new Date().toISOString(), message)).run(stop.signal);
