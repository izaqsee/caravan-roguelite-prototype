import { test } from "@playwright/test";

import { expectAreaVisible, expectScreenVisible, expectTestIdVisible } from "../support/assertions";
import { goToRunMidbattle } from "../support/flows";

test("RUN-READ-MIDBATTLE", async ({ page }) => {
  await goToRunMidbattle(page, "wayfinder");

  await expectScreenVisible(page, "run");
  await expectAreaVisible(page, "header");
  await expectAreaVisible(page, "battlefield");
  await expectAreaVisible(page, "queue");
  await expectAreaVisible(page, "recent-events");
  await expectTestIdVisible(page, "run-recent-line-summary");
  await expectTestIdVisible(page, "run-next-actor-card");
  await expectTestIdVisible(page, "run-recent-event-item-0");
});
