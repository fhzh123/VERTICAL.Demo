import { expect, test } from "./fixtures";
import { openSidebarIfNeeded } from "./helpers/ui";

test.use({ mockOptions: { loggedIn: true } });

test("모바일에서 같은 에이전트의 다른 세션을 누르면 서랍이 닫힌다", async ({ page, api }, info) => {
  test.skip(info.project.name !== "mobile-390", "서랍은 모바일에만 있습니다.");
  api.seedSessions(2);
  await page.goto("/agent/proposal");
  await openSidebarIfNeeded(page);
  await page.getByRole("link", { name: "테스트 세션 2" }).click();
  await expect(page).toHaveURL(/\?s=/);
  await expect(page.locator(".scrim")).toHaveCount(0);
});
