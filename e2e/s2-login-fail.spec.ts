import { expect, test } from "./fixtures";
import { LOGIN_FAIL_MESSAGE, TEST_USER } from "./helpers/api-mock";
import { fillLogin, loginDialog, openLoginFromGuest } from "./helpers/ui";

test("S2 틀린 비밀번호와 없는 이메일이 같은 실패 문구를 보여 준다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  await openLoginFromGuest(page);

  await fillLogin(page, TEST_USER.email, "wrong-password");
  const wrongPassword = loginDialog(page).getByText(LOGIN_FAIL_MESSAGE);
  await expect(wrongPassword).toBeVisible();
  const first = (await wrongPassword.textContent())?.trim();

  await fillLogin(page, "nobody@example.com", TEST_USER.password);
  const missingEmail = loginDialog(page).getByText(LOGIN_FAIL_MESSAGE);
  await expect(missingEmail).toBeVisible();
  const second = (await missingEmail.textContent())?.trim();

  expect(first).toBe(LOGIN_FAIL_MESSAGE);
  expect(second).toBe(first);
});
