import { expect, test } from "./fixtures";
import { TEST_USER } from "./helpers/api-mock";
import { loginAsTestUser, openLoginFromGuest, openSidebarIfNeeded } from "./helpers/ui";

test("S3 로그인 후 새로고침해도 로그인이 유지된다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  await openLoginFromGuest(page);
  await loginAsTestUser(page);

  await openSidebarIfNeeded(page);
  await expect(page.getByText(TEST_USER.displayName)).toBeVisible();
  await expect(page.getByText(TEST_USER.email)).toBeVisible();

  await page.reload();
  await openSidebarIfNeeded(page);
  await expect(page.getByText(TEST_USER.displayName)).toBeVisible();
  await expect(page.getByText(TEST_USER.email)).toBeVisible();
  await expect(page.getByText("Guest")).toHaveCount(0);
});
