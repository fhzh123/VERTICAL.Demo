import { expect, test } from "./fixtures";

test.use({ mockOptions: { loggedIn: true } });

test("S5 질문 10번을 쓴 세션은 입력창이 잠기고 안내 문구가 보인다", async ({ page, api }) => {
  const session = api.seedTurnLimitSession();
  await page.goto(`/agent/proposal?s=${session.id}`);

  await expect(page.getByText("이 대화의 질문 10번을 모두 썼습니다. 새 대화를 시작해 주세요.")).toBeVisible();
  await expect(page.getByRole("textbox").first()).toBeDisabled();
});
