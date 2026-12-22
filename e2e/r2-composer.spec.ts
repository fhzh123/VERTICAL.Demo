import { expect, test } from "./fixtures";
import { closeSidebarIfOpen, loginAsTestUser, loginDialog, openSidebarIfNeeded, sendPrompt } from "./helpers/ui";

test.use({ mockOptions: { loggedIn: true, holdRuns: true } });

const FILE = { name: "scenario.txt", mimeType: "text/plain", buffer: Buffer.from("e2e") };
const LIMIT = "이 대화의 질문 10번을 모두 썼습니다. 새 대화를 시작해 주세요.";

test("10번째 질문이 실패하면 대화 조회가 잠시 막혀도 입력이 다시 풀린다", async ({ page, api }) => {
  api.seedSessions(1);
  const [session] = api.sessions;
  session.turnCount = 9;
  await page.goto(`/agent/proposal?s=${session.id}`);
  await sendPrompt(page, "열 번째 질문");
  await expect(page.getByText("이 대화에서 0번 더 질문할 수 있어요.")).toBeVisible();

  let failures = 0;
  await page.route(`**/api/sessions/${session.id}`, (route) => {
    if (failures >= 2) return route.fallback();
    failures += 1;
    return route.fulfill({ status: 503, json: { error: { code: "AGENT_OFFLINE", message: "" } } });
  });
  api.failRuns();
  await expect(page.getByText(LIMIT)).toBeVisible();
  await expect(page.getByText("이 대화에서 1번 더 질문할 수 있어요.")).toBeVisible();
  expect(failures).toBe(2);
  await expect(page.locator("#prompt")).toBeEnabled();
  await expect(page.getByRole("button", { name: "다시 보내기" })).toBeEnabled();
});

test("다른 대화로 옮기면 쓰던 글과 첨부가 함께 비워진다", async ({ page, api }) => {
  api.seedSessions(2, "law");
  const [first, second] = api.sessions;
  await page.goto(`/agent/law?s=${first.id}`);
  await page.locator("#prompt").fill("첫 대화에 쓰던 글");
  await page.locator("input[type=file]").setInputFiles(FILE);
  await expect(page.getByText(FILE.name)).toBeVisible();

  await openSidebarIfNeeded(page);
  await page.getByRole("link", { name: second.title }).click();
  await expect(page).toHaveURL(new RegExp(second.id));
  await closeSidebarIfOpen(page);
  await expect(page.getByText("이전 질문 2")).toBeVisible();
  await expect(page.locator("#prompt")).toHaveValue("");
  await expect(page.getByText(FILE.name)).toHaveCount(0);
});

test("새 대화가 세션 주소를 받거나 같은 대화에서 다시 로그인하면 글과 첨부를 유지한다", async ({ page, api }) => {
  await page.goto("/agent/law");
  await sendPrompt(page, "첫 질문");
  await page.locator("#prompt").fill("이어서 쓰는 글");
  await expect(page).toHaveURL(/\?s=/);
  await expect(page.locator("#prompt")).toHaveValue("이어서 쓰는 글");
  // 질문을 보내는 동안에는 첨부가 막혀 있어 세션 주소를 받은 뒤에 붙입니다.
  await page.locator("input[type=file]").setInputFiles(FILE);
  await expect(page.getByText(FILE.name)).toBeVisible();

  api.loggedIn = false;
  await expect(loginDialog(page)).toBeVisible();
  await loginAsTestUser(page);
  await expect(page.locator("#prompt")).toHaveValue("이어서 쓰는 글");
  await expect(page.getByText(FILE.name)).toBeVisible();
});

test("파일만 붙이면 요청을 적어 달라고 알리고 글을 적으면 보낼 수 있다", async ({ page, api }) => {
  void api;
  for (const [path, file] of [
    ["/agent/law", FILE],
    ["/agent/proposal", { ...FILE, name: "rfp.pdf", mimeType: "application/pdf" }],
  ] as const) {
    await page.goto(path);
    const prompt = page.locator("#prompt");
    const hint = page.getByText("파일과 함께 보낼 요청을 적어 주세요.");
    await expect(prompt).toHaveAttribute("placeholder", /적어 주세요\. .*함께 첨부할 수 있어요/);
    await page.locator("input[type=file]").setInputFiles(file);
    await expect(hint).toBeVisible();
    await expect(page.getByRole("button", { name: "보내기" })).toBeDisabled();
    await prompt.fill("요약해 주세요");
    await expect(hint).toBeHidden();
    await expect(page.getByRole("button", { name: "보내기" })).toBeEnabled();
  }
});
