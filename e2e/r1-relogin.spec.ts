import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { gate, TEST_USER, unauthenticated, type ApiMock } from "./helpers/api-mock";
import { fillLogin, loginAsTestUser, loginDialog, openSidebarIfNeeded, sendPrompt } from "./helpers/ui";

test.use({ mockOptions: { loggedIn: true, holdRuns: true } });

const DRAFT = "보내지 않은 다음 질문";

/** 멈추기 요청이 늦어지는 동안 상태 조회가 먼저 401을 받은 상황을 만듭니다. */
async function expireWhileStopping(page: Page, api: ApiMock) {
  const cancel = gate();
  let cancelled = false;
  await page.route("**/api/runs/*/cancel", async (route) => {
    await cancel.opened;
    await unauthenticated(route);
    cancelled = true;
  });
  await page.goto("/agent/law");
  await sendPrompt(page, "첫 질문");
  await page.locator("#prompt").fill(DRAFT);
  await page.getByRole("button", { name: "답변 멈추기" }).click();
  api.loggedIn = false;
  await expect(loginDialog(page)).toBeVisible();
  return {
    async failCancel() {
      cancel.open();
      await expect.poll(() => cancelled).toBe(true);
      // 화면이 응답을 처리할 틈을 줍니다.
      await page.waitForTimeout(200);
    },
  };
}

async function expectSignedIn(page: Page) {
  await expect(loginDialog(page)).toBeHidden();
  await expect(page.locator("#prompt")).toHaveValue(DRAFT);
  await openSidebarIfNeeded(page);
  await expect(page.getByText(TEST_USER.email)).toBeVisible();
}

test("로그인하는 중에 늦은 401이 와도 로그인하면 창이 닫힌다", async ({ page, api }) => {
  const stop = await expireWhileStopping(page, api);
  const login = gate();
  await page.route("**/api/auth/login", async (route) => {
    await login.opened;
    await route.fallback();
  });
  await fillLogin(page, TEST_USER.email, TEST_USER.password);
  await expect(page.getByRole("button", { name: "로그인하는 중" })).toBeVisible();
  await stop.failCancel();
  login.open();
  await expectSignedIn(page);
});

test("다시 로그인한 뒤에 온 옛 401은 로그인 상태를 바꾸지 않는다", async ({ page, api }) => {
  const stop = await expireWhileStopping(page, api);
  await loginAsTestUser(page);
  await stop.failCancel();
  await expectSignedIn(page);
});

test("사용자가 닫은 로그인 창은 늦은 401로 다시 열리지 않는다", async ({ page, api }) => {
  const stop = await expireWhileStopping(page, api);
  await page.keyboard.press("Escape");
  await expect(loginDialog(page)).toBeHidden();
  await stop.failCancel();
  await expect(loginDialog(page)).toBeHidden();
});

test("세션 목록이 401을 받으면 로그인 창을 띄우고 쓰던 글을 남긴다", async ({ page, api }) => {
  await page.goto("/agent/law");
  await sendPrompt(page, "첫 질문");
  await page.locator("#prompt").fill(DRAFT);
  await expect(page.getByText(/질문을 살펴보는 중|근거를 찾는 중|답변을 쓰는 중/)).toBeVisible();

  let expired = true;
  await page.route("**/api/sessions", (route) => (expired ? unauthenticated(route) : route.fallback()));
  api.releaseRuns();
  await expect(loginDialog(page)).toBeVisible();
  await expect(page.locator(".account-email")).toHaveCount(0);

  expired = false;
  await loginAsTestUser(page);
  await expectSignedIn(page);
  await expect(page.getByText("세션 1/10")).toBeVisible();
});
