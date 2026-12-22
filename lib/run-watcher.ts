import { ApiError } from "./api-client";
import type { RunResponse, RunStatus } from "./api-types";
import { api } from "./login-session";

export const POLL_INTERVAL_MS = 2000;

export function isActive(status: RunStatus) {
  return status === "queued" || status === "running";
}

type Handlers = {
  onUpdate: (run: RunResponse) => void;
  /** 로그인 만료나 없는 작업처럼 다시 물어도 소용없는 오류 */
  onStop: (error: ApiError) => void;
};

/**
 * 답변이 끝날 때까지 상태를 확인합니다. 앞 요청이 끝난 뒤에 다음 확인을 예약하므로 요청이 겹치지 않고,
 * 화면이 숨겨지면 멈췄다가 돌아오면 바로 한 번 확인합니다.
 */
export function watchRun(runId: string, { onUpdate, onStop }: Handlers) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let checking = false;
  let again = false;

  const check = async () => {
    if (controller.signal.aborted) return;
    if (checking) {
      again = true;
      return;
    }
    clearTimeout(timer);
    checking = true;
    try {
      const run = await api<RunResponse>(`/api/runs/${encodeURIComponent(runId)}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!isActive(run.status)) stop();
      onUpdate(run);
    } catch (err) {
      if (controller.signal.aborted) return;
      // 연결이 잠깐 끊기거나 서버가 5xx를 줘도 작업은 계속되고 있으므로 다음 차례에 다시 확인합니다.
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        stop();
        onStop(err);
      }
    } finally {
      checking = false;
      if (!controller.signal.aborted) {
        const now = again;
        again = false;
        // 숨은 화면에서는 예약하지 않습니다. 다시 보이면 onVisibility가 바로 확인합니다.
        if (!document.hidden) {
          if (now) void check();
          else timer = setTimeout(check, POLL_INTERVAL_MS);
        }
      }
    }
  };

  const onVisibility = () => {
    clearTimeout(timer);
    if (!document.hidden) void check();
  };

  function stop() {
    controller.abort();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  document.addEventListener("visibilitychange", onVisibility);
  if (!document.hidden) void check();
  return { check, stop };
}
