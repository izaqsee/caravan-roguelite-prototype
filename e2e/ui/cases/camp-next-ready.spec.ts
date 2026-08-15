import { expect, test } from "@playwright/test";

import { expectAreaVisible, expectScreenVisible, expectTestIdVisible } from "../support/assertions";
import { goToCampReady } from "../support/flows";

test("CAMP-NEXT-READY", async ({ page }) => {
  await goToCampReady(page, "wayfinder");

  await expectScreenVisible(page, "camp");
  await expectAreaVisible(page, "header");
  await expectAreaVisible(page, "offers");
  await expectAreaVisible(page, "inventory");
  await expectAreaVisible(page, "carriages");
  await expectAreaVisible(page, "footer");
  await expectAreaVisible(page, "next-wave");
  await expectTestIdVisible(page, "camp-next-wave-button");
  await expect(page.getByTestId("camp-next-wave-button")).toBeEnabled();
  await expect(page.locator("[data-block-reason]")).toHaveCount(0);
});
