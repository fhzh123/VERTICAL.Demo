import { afterEach, describe, expect, it, vi } from "vitest";
import { getAgent } from "../../lib/agents";
import { api, runErrorMessage } from "../../lib/api-client";
import { rejectReason, uploadType } from "../../lib/attachments";
import { formatElapsed, progressLabel, safeLink } from "../../lib/chat-view";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("첨부 규칙", () => {
  const proposal = getAgent("proposal")!.attachment!;
  const law = getAgent("law")!.attachment!;
  const MB = 1024 * 1024;

  it("에이전트마다 정해진 확장자만 받는다", () => {
    expect(rejectReason(proposal, [{ name: "요청서.PDF", size: 10 }])).toBeUndefined();
    expect(rejectReason(law, [{ name: "사건.md", size: 10 }])).toBeUndefined();
    for (const name of ["그림.png", "문서.docx", "발표.pptx", "사건.txt", "이름만"]) {
      expect(rejectReason(proposal, [{ name, size: 10 }])).toBe(proposal.rejectHint);
    }
    expect(rejectReason(law, [{ name: "사건.pdf", size: 10 }])).toBe(law.rejectHint);
  });

  it("개수, 빈 파일, 크기를 확인한다", () => {
    expect(rejectReason(law, [{ name: "a.md", size: 1 }, { name: "b.md", size: 1 }])).toContain("1개");
    expect(rejectReason(law, [{ name: "a.md", size: 0 }])).toContain("빈 파일");
    expect(rejectReason(law, [{ name: "a.md", size: 5 * MB }])).toBeUndefined();
    expect(rejectReason(law, [{ name: "a.md", size: 5 * MB + 1 }])).toContain("5MB");
    expect(rejectReason(proposal, [{ name: "a.pdf", size: 20 * MB + 1 }])).toContain("20MB");
  });

  it("파일 종류를 확장자로 정한다", () => {
    expect(uploadType("a.MD")).toBe("text/markdown");
    expect(uploadType("a.pdf")).toBe("application/pdf");
  });
});

describe("표시 문구", () => {
  it("단계를 모르면 준비 중으로 보여준다", () => {
    expect(progressLabel("queued", null)).toBe("순서를 기다리는 중");
    expect(progressLabel("running", "writing")).toBe("답변을 쓰는 중");
    expect(progressLabel("running", null)).toBe("답변을 준비하는 중");
  });

  it("경과 시간을 적고 음수는 0초로 둔다", () => {
    expect(formatElapsed(-500)).toBe("0초");
    expect(formatElapsed(65_000)).toBe("1분 5초");
  });

  it("http와 https 링크만 남긴다", () => {
    expect(safeLink("https://example.com")).toBe("https://example.com");
    for (const url of ["javascript:alert(1)", "data:text/html,x", "//example.com", "/settings", "mailto:a@example.com"]) {
      expect(safeLink(url)).toBe("");
    }
  });

  it("모르는 실패 코드에도 문구가 있다", () => {
    expect(runErrorMessage("SOMETHING_NEW")).toBe("답변을 만들지 못했습니다.");
    expect(runErrorMessage(null)).toBe("답변을 만들지 못했습니다.");
  });
});

describe("api", () => {
  it("오류 코드를 정해진 문구로 바꾼다", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: { code: "TURN_LIMIT", message: "x" } }), { status: 409 }));
    await expect(api("/api/chat")).rejects.toMatchObject({ code: "TURN_LIMIT", status: 409, message: expect.stringContaining("10번") });
  });

  it("연결 실패와 JSON이 아닌 오류를 구분한다", async () => {
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    await expect(api("/api/chat")).rejects.toMatchObject({ code: "NETWORK" });
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 502 }));
    await expect(api("/api/chat")).rejects.toMatchObject({ code: "UNKNOWN", status: 502 });
  });
});

describe("설정", () => {
  it("v0.1 키와 모델은 지우고 화면 모드와 사이드바는 남긴다", async () => {
    const data = new Map([["seldongi.settings.v1", JSON.stringify({ apiKey: "old", model: "old", theme: "dark", sidebarOpen: false })]]);
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) },
    });
    const { readSettings } = await import("../../lib/store");
    expect(readSettings()).toEqual({ theme: "dark", sidebarOpen: false });
    expect(JSON.parse(data.get("seldongi.settings.v1")!)).toEqual({ theme: "dark", sidebarOpen: false });
  });
});
