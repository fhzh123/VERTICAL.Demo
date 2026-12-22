import { expect, test } from "./fixtures";
import { fillLogin, loginDialog, openSidebarIfNeeded } from "./helpers/ui";
import { TEST_USER } from "./helpers/api-mock";

test("S1 Guest가 제안서 카드를 누르면 로그인 창이 뜨고, 로그인 후 제안서 화면으로 간다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  await openSidebarIfNeeded(page);
  await expect(page.getByText("Guest")).toBeVisible();

  await page.locator('.agent-card[data-agent="proposal"]').click();
  await expect(page).toHaveURL("/");
  await expect(loginDialog(page)).toBeVisible();
  await expect(loginDialog(page).getByText("셀동이에게 일을 맡겨 보세요")).toBeVisible();

  await fillLogin(page, TEST_USER.email, TEST_USER.password);
  await expect(page).toHaveURL(/\/agent\/proposal/);
  await expect(page.getByText("제안서 에이전트")).toBeVisible();
});
