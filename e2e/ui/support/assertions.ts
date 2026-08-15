import { expect, type Locator, type Page } from "@playwright/test";

export async function expectScreenVisible(page: Page, screen: string): Promise<void> {
  await expect(page.locator(`[data-ui-screen="${screen}"]`)).toBeVisible();
}

export async function expectAreaVisible(page: Page, area: string): Promise<void> {
  const locator = page.locator(`[data-ui-area="${area}"]`);
  await expect
    .poll(
      async () => {
        const count = await locator.count();
        for (let index = 0; index < count; index += 1) {
          if (await locator.nth(index).isVisible().catch(() => false)) {
            return true;
          }
        }
        return false;
      },
      { message: `Expected [data-ui-area="${area}"] to be visible` },
    )
    .toBe(true);
}

export async function expectTestIdVisible(page: Page, testId: string): Promise<void> {
  await expect(page.getByTestId(testId)).toBeVisible();
}

export async function expectTextNotEndingWithDash(locator: Locator): Promise<void> {
  await expect
    .poll(
      async () => ((await locator.textContent()) ?? "").trim(),
      { message: "Expected visible summary text to resolve away from the placeholder '-'" },
    )
    .not.toMatch(/-\s*$/);
}
