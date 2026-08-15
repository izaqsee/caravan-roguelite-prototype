import { expect, test } from "@playwright/test";

import { expectAreaVisible, expectScreenVisible, expectTestIdVisible } from "../support/assertions";
import { gotoStart } from "../support/flows";

test("HELP-FIND-START", async ({ page }) => {
  await gotoStart(page);
  await expectTestIdVisible(page, "start-help-link");

  await page.getByTestId("start-help-link").click();

  await expect(page).toHaveURL(/\/help\?from=start/);
  await expectScreenVisible(page, "help");
  await expectAreaVisible(page, "header");
  await expectAreaVisible(page, "toc");
  await expectAreaVisible(page, "content");
  await expectTestIdVisible(page, "help-back-link");
  await expectTestIdVisible(page, "help-toc-item-ゲームの流れ");

  await page.getByTestId("help-toc-item-ゲームの流れ").click();
  await expect(page.locator('[data-help-section="ゲームの流れ"]')).toBeVisible();

  await page.getByTestId("help-back-link").click();
  await expectScreenVisible(page, "start");
});
