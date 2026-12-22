import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchRun } from "../../lib/run-watcher";

const running = { status: "running", stage: "collecting", startedAt: null, errorCode: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let page: EventTarget & { hidden: boolean };
let fetchMock: ReturnType<typeof vi.fn>;
const onUpdate = vi.fn();
const onStop = vi.fn();

function setHidden(hidden: boolean) {
  page.hidden = hidden;
  page.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign(new EventTarget(), { hidden: false });
  fetchMock = vi.fn(async () => json(running));
  vi.stubGlobal("document", page);
  vi.stubGlobal("fetch", fetchMock);
  onUpdate.mockReset();
  onStop.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("watchRun", () => {
  it("바로 한 번 확인하고 2초마다 다시 확인한다", async () => {
    const watcher = watchRun("run", { onUpdate, onStop });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    watcher.stop();
  });

  it("숨김 상태에서는 멈추고 돌아오면 바로 확인한다", async () => {
    const watcher = watchRun("run", { onUpdate, onStop });
    await vi.advanceTimersByTimeAsync(0);
    setHidden(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it("확인 중에 화면을 잠깐 열었다 다시 숨기면 더 확인하지 않는다", async () => {
    let answer = (_: Response) => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const watcher = watchRun("run", { onUpdate, onStop });
    setHidden(true);
    setHidden(false);
    setHidden(true);
    answer(json(running));
    await vi.advanceTimersByTimeAsync(20000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setHidden(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    watcher.stop();
  });

  it("끝난 작업은 더 확인하지 않는다", async () => {
    fetchMock.mockImplementation(async () => json({ ...running, status: "succeeded" }));
    watchRun("run", { onUpdate, onStop });
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("연결 오류와 서버 오류에는 계속 확인한다", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(json({}, 500));
    const watcher = watchRun("run", { onUpdate, onStop });
    await vi.advanceTimersByTimeAsync(4000);
    expect(onStop).not.toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    watcher.stop();
  });

  it("로그인이 만료되면 멈추고 알린다", async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: "UNAUTHENTICATED", message: "" } }, 401));
    watchRun("run", { onUpdate, onStop });
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("멈춘 뒤 도착한 응답은 버린다", async () => {
    let answer = (_: Response) => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    const watcher = watchRun("run", { onUpdate, onStop });
    watcher.stop();
    answer(json(running));
    await vi.advanceTimersByTimeAsync(5000);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
