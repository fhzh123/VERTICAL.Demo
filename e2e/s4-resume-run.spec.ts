import { expect, test } from "./fixtures";
import { loginAsTestUser, openLoginFromGuest, sendPrompt } from "./helpers/ui";

test.use({ mockOptions: { holdRuns: true, answerText: "이어받은 테스트 답변입니다." } });

test("S4 답변을 기다리는 중 새로고침해도 진행을 이어받고 답을 보여 준다", async ({ page, api }) => {
  await page.goto("/");
  await openLoginFromGuest(page);
  await loginAsTestUser(page);

  await page.goto("/agent/proposal");
  await sendPrompt(page, "자동 레드티밍 파이프라인은 어떤 구조야?");

  await expect(
    page.getByText(/순서를 기다리는 중|질문을 살펴보는 중|근거를 찾는 중|답변을 쓰는 중|답변을 준비하는 중/),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByText(/순서를 기다리는 중|질문을 살펴보는 중|근거를 찾는 중|답변을 쓰는 중|답변을 준비하는 중/),
  ).toBeVisible();

  api.releaseRuns();
  await expect(page.getByText("이어받은 테스트 답변입니다.")).toBeVisible({ timeout: 15_000 });
});
