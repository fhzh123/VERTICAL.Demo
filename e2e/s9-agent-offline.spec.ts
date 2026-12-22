import { expect, test } from "./fixtures";
import { sendPrompt } from "./helpers/ui";

test.use({ mockOptions: { loggedIn: true } });

test("S9 백엔드가 꺼져 있으면 안내하고 질문과 횟수를 그대로 둔다", async ({ page, api }) => {
  void api;
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "AGENT_OFFLINE", message: "셀동이가 잠시 자리를 비웠습니다." } }),
    }),
  );
  await page.goto("/agent/proposal");
  await sendPrompt(page, "꺼져 있을 때 보낸 질문입니다.");

  await expect(page.getByText("셀동이가 잠시 자리를 비웠습니다. 잠시 뒤 다시 시도해 주세요.")).toBeVisible();
  await expect(page.getByRole("textbox").first()).toHaveValue("꺼져 있을 때 보낸 질문입니다.");
  await expect(page).toHaveURL("/agent/proposal");
});
