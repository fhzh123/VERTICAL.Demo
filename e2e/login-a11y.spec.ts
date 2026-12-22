import { expect, test } from "./fixtures";
import { loginDialog, openLoginFromGuest } from "./helpers/ui";

test("로그인 창은 Esc로 닫히고 연 버튼으로 포커스가 돌아간다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  const trigger = await openLoginFromGuest(page);
  const dialog = loginDialog(page);

  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog.getByLabel("회사 이메일")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});
