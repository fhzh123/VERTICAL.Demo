import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../lib/api-client";
import { onLoginExpired, startLoginGeneration, trackExpiry } from "../../lib/login-session";

const expired = vi.fn();
const reject = (error: Error) => trackExpiry(() => Promise.reject(error)).catch((err: unknown) => err);

afterEach(() => expired.mockReset());

describe("trackExpiry", () => {
  it("401이면 만료를 알리고 오류를 그대로 던진다", async () => {
    const off = onLoginExpired(expired);
    const error = new ApiError("UNAUTHENTICATED", 401);
    expect(await reject(error)).toBe(error);
    expect(expired).toHaveBeenCalledTimes(1);
    off();
  });

  it("다시 로그인하기 전에 보낸 요청의 늦은 401은 알리지 않는다", async () => {
    const off = onLoginExpired(expired);
    let fail = (_: Error) => {};
    const late = trackExpiry(() => new Promise((_, no) => (fail = no))).catch(() => undefined);
    startLoginGeneration();
    fail(new ApiError("UNAUTHENTICATED", 401));
    await late;
    expect(expired).not.toHaveBeenCalled();
    off();
  });

  it("파일 저장소의 401과 다른 오류는 로그인 만료로 보지 않는다", async () => {
    const off = onLoginExpired(expired);
    await reject(new ApiError("UNKNOWN", 401));
    await reject(new ApiError("AGENT_OFFLINE", 503));
    expect(expired).not.toHaveBeenCalled();
    off();
  });
});
