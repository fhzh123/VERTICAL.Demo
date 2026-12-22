import { expect, type Page } from "@playwright/test";
import { TEST_USER } from "./api-mock";

export async function openSidebarIfNeeded(page: Page) {
  // 서랍이 이미 열려 있으면 메뉴 단추가 가려져 누를 수 없습니다.
  if (await page.locator(".scrim").isVisible().catch(() => false)) return;
  const menu = page.getByRole("button", { name: "메뉴 열기" });
  if (await menu.isVisible().catch(() => false)) {
    await menu.click();
  }
}

export async function closeSidebarIfOpen(page: Page) {
  const scrim = page.locator(".scrim");
  if (await scrim.isVisible().catch(() => false)) {
    // 서랍이 화면 왼쪽을 덮으므로 오른쪽 끝을 누릅니다.
    const box = await scrim.boundingBox();
    if (box) await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
    await expect(scrim).toBeHidden();
  }
}

export function loginDialog(page: Page) {
  return page.getByRole("dialog");
}

export async function openLoginFromGuest(page: Page) {
  await openSidebarIfNeeded(page);
  const login = page.getByRole("button", { name: "로그인", exact: true });
  await expect(login).toBeVisible();
  await login.click();
  await expect(loginDialog(page)).toBeVisible();
  return login;
}

export async function fillLogin(page: Page, email: string, password: string) {
  const dialog = loginDialog(page);
  await dialog.getByLabel("회사 이메일").fill(email);
  await dialog.getByLabel("비밀번호").fill(password);
  await dialog.getByRole("button", { name: "로그인", exact: true }).click();
}

export async function loginAsTestUser(page: Page) {
  await fillLogin(page, TEST_USER.email, TEST_USER.password);
  await expect(loginDialog(page)).toBeHidden();
}

export async function sendPrompt(page: Page, text: string) {
  const box = page.getByRole("textbox").first();
  await box.fill(text);
  const send = page.getByRole("button", { name: "보내기" });
  await expect(send).toBeEnabled();
  await send.click();
}
