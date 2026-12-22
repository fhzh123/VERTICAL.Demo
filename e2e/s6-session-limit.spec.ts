import { expect, test } from "./fixtures";
import { closeSidebarIfOpen, openSidebarIfNeeded, sendPrompt } from "./helpers/ui";

test.use({ mockOptions: { loggedIn: true, completeAfterPolls: 1, answerText: "삭제 후 새 대화 답변입니다." } });

test("S6 세션 10개에서는 새 질문이 거절되고, 하나를 지우면 다시 보낼 수 있다", async ({ page, api }) => {
  api.seedSessions(10);
  await page.goto("/agent/proposal");
  await sendPrompt(page, "새 대화 첫 질문입니다.");

  await expect(
    page.getByText("세션 10개를 모두 쓰고 있습니다. 쓰지 않는 세션을 삭제하면 새로 시작할 수 있어요."),
  ).toBeVisible();

  await openSidebarIfNeeded(page);
  await page.getByRole("button", { name: '"테스트 세션 1" 세션 삭제', exact: true }).click();
  await page.getByRole("group", { name: "세션 삭제 확인" }).getByRole("button", { name: "삭제", exact: true }).click();

  await expect(page.getByText("테스트 세션 1", { exact: true })).toHaveCount(0);
  await closeSidebarIfOpen(page);
  await sendPrompt(page, "삭제 뒤 다시 보내는 질문입니다.");
  await expect(page.getByText("삭제 후 새 대화 답변입니다.")).toBeVisible({ timeout: 15_000 });
});
