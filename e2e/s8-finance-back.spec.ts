import { expect, test } from "./fixtures";

test("S8 금융 카드에서 뒤로 가면 이전 화면, 주소로 들어오면 첫 화면으로 간다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  await page.locator('.agent-card[data-agent="finance"]').click();
  await expect(page).toHaveURL(/\/agent\/finance/);
  await expect(page.getByRole("heading", { name: "공사중" })).toBeVisible();
  await expect(page.getByText("금융 에이전트를 만들고 있어요. 준비되면 업데이트에서 알려드릴게요.")).toBeVisible();

  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/agent/finance");
  await expect(page.getByRole("heading", { name: "공사중" })).toBeVisible();
  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await expect(page).toHaveURL("/");
});
