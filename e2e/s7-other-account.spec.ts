import { expect, test } from "./fixtures";

test.use({ mockOptions: { loggedIn: true } });

// 서버가 다른 계정의 세션을 404로 막는 것은 tests/api가 확인합니다. 여기서는 그 응답을 받은 화면을 봅니다.
test("S7 다른 계정의 세션 주소로 들어오면 대화를 보여 주지 않는다", async ({ page, api }) => {
  void api;
  await page.goto("/agent/proposal?s=00000000-0000-4000-8000-000000000007");
  await expect(page.getByText(/대화를 찾을 수 없/).first()).toBeVisible();
});
