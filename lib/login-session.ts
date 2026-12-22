import { api as request, ApiError } from "./api-client";

type Init = Parameters<typeof request>[1];

// 로그인할 때마다 올라갑니다. 앞 로그인 때 보낸 요청의 늦은 401을 가려내는 데 씁니다.
let generation = 0;
let expired: (() => void) | null = null;

export function loginGeneration() {
  return generation;
}

export function startLoginGeneration() {
  generation++;
}

/** 지금 로그인이 만료됐을 때 부를 함수를 등록합니다. AuthProvider에서 한 번만 씁니다. */
export function onLoginExpired(listener: () => void) {
  expired = listener;
  return () => {
    if (expired === listener) expired = null;
  };
}

/** 401이 오면 로그인 만료를 알리고 오류는 그대로 던집니다. */
export async function trackExpiry<T>(work: () => Promise<T>): Promise<T> {
  const sentIn = generation;
  try {
    return await work();
  } catch (err) {
    // 저장소가 준 401과 섞이지 않게 상태 번호가 아니라 우리 API의 코드로 봅니다.
    if (err instanceof ApiError && err.code === "UNAUTHENTICATED" && sentIn === generation) expired?.();
    throw err;
  }
}

/** 로그인이 필요한 API는 모두 이 함수로 부릅니다. */
export function api<T = void>(path: string, init?: Init) {
  return trackExpiry(() => request<T>(path, init));
}
