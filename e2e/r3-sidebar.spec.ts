import { expect, test } from "./fixtures";
import { closeSidebarIfOpen, openSidebarIfNeeded } from "./helpers/ui";

test("닫힌 모바일 메뉴는 탭 순서와 접근성 트리에서 빠지고, 닫으면 여는 버튼으로 포커스가 돌아간다", async ({ page, api, isMobile }) => {
  test.skip(!isMobile, "모바일 전용");
  void api;
  await page.goto("/");
  const menu = page.getByRole("button", { name: "메뉴 열기" });
  const newChat = page.getByRole("link", { name: "새 대화" });
  await expect(menu).toBeVisible();
  await expect(newChat).toHaveCount(0);
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest(".sidebar")))).toBe(false);
  }

  await menu.click();
  await expect(newChat).toBeVisible();
  await closeSidebarIfOpen(page);
  await expect(menu).toBeFocused();
  await expect(newChat).toHaveCount(0);

  await menu.click();
  await page.getByRole("button", { name: "사이드바 접기" }).click();
  await expect(menu).toBeFocused();
});

test("세션과 업데이트 탭은 화살표로 옮기고 선택된 탭만 Tab 순서에 있다", async ({ page, api }) => {
  void api;
  await page.goto("/");
  await openSidebarIfNeeded(page);
  const sessions = page.getByRole("tab", { name: "세션" });
  const updates = page.getByRole("tab", { name: "업데이트" });
  await sessions.focus();
  for (const [key, next, previous] of [
    ["ArrowRight", updates, sessions],
    ["ArrowRight", sessions, updates],
    ["ArrowLeft", updates, sessions],
    ["Home", sessions, updates],
    ["End", updates, sessions],
  ] as const) {
    await page.keyboard.press(key);
    await expect(next).toBeFocused();
    await expect(next).toHaveAttribute("aria-selected", "true");
    await expect(next).toHaveAttribute("tabindex", "0");
    await expect(previous).toHaveAttribute("tabindex", "-1");
  }
});
