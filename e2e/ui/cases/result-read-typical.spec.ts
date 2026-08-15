import { expect, test } from "@playwright/test";

import { expectAreaVisible, expectScreenVisible, expectTestIdVisible } from "../support/assertions";
import { playToResult } from "../support/flows";

test("RESULT-READ-TYPICAL", async ({ page }) => {
  test.slow();

  await playToResult(page, "wayfinder");

  await expectScreenVisible(page, "result");
  await expectAreaVisible(page, "overview");
  await expectAreaVisible(page, "final-gms");
  await expectAreaVisible(page, "final-loadout");
  await expectAreaVisible(page, "combat");
  await expectAreaVisible(page, "shop-progression");
  await expectAreaVisible(page, "wave-breakdown");
  await expectTestIdVisible(page, "result-help-link");
  await expectTestIdVisible(page, "result-overview-summary");
  await expect(page.locator('[data-testid^="result-final-gm-summary-"]').first()).toBeVisible();
  await expectTestIdVisible(page, "result-final-loadout-toggle");
  await expectTestIdVisible(page, "result-wave-breakdown-toggle");
});
