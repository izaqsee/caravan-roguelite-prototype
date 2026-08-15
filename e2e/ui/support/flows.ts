import { expect, type Page } from "@playwright/test";

import { expectScreenVisible, expectTestIdVisible, expectTextNotEndingWithDash } from "./assertions";

const RESULT_WAIT_MS = 240_000;
const RESULT_WAVE_LOOP_MAX = 10;

export async function gotoStart(page: Page): Promise<void> {
  await page.goto("/start");
  await expectScreenVisible(page, "start");
}

export async function startLeaderRun(page: Page, leaderId = "wayfinder"): Promise<void> {
  await gotoStart(page);
  const modeNextButton = page.getByTestId("start-mode-next");
  if (await modeNextButton.isVisible().catch(() => false)) {
    await modeNextButton.click();
  }
  await expectTestIdVisible(page, `start-leader-start-${leaderId}`);
  await page.getByTestId(`start-leader-start-${leaderId}`).click();
  await expectScreenVisible(page, "camp");
  const guideSkipButton = page.getByTestId("camp-first-run-guide-skip");
  if (await guideSkipButton.isVisible().catch(() => false)) {
    await guideSkipButton.click();
  }
}

export async function goToCampReady(page: Page, leaderId = "wayfinder"): Promise<void> {
  await startLeaderRun(page, leaderId);
  await expect(page.getByTestId("camp-next-wave-button")).toBeEnabled();
}

export async function goToRunMidbattle(page: Page, leaderId = "wayfinder"): Promise<void> {
  await goToCampReady(page, leaderId);
  await page.getByTestId("camp-next-wave-button").click();
  await expectScreenVisible(page, "run");
  await expect(page.getByTestId("run-battle-start-button")).toBeVisible();
  await page.getByTestId("run-battle-start-button").click();
  await expect(page.getByTestId("run-speed-2x")).toBeVisible();
  await page.getByTestId("run-speed-2x").click();
  await expectTextNotEndingWithDash(page.getByTestId("run-recent-line-summary"));
}

async function keepRunAdvancing(page: Page): Promise<void> {
  const startButton = page.getByTestId("run-battle-start-button");
  if (await startButton.isVisible().catch(() => false)) {
    await startButton.click();
  }

  const resumeButton = page.getByTestId("run-battle-resume-button");
  if (await resumeButton.isVisible().catch(() => false)) {
    await resumeButton.click();
  }

  const speed2xButton = page.getByTestId("run-speed-2x");
  if (await speed2xButton.isVisible().catch(() => false)) {
    await speed2xButton.click();
  }
}

async function waitForRunResolution(page: Page): Promise<"camp" | "result"> {
  const deadline = Date.now() + RESULT_WAIT_MS;
  while (Date.now() < deadline) {
    if (await page.locator('[data-ui-screen="result"]').isVisible().catch(() => false)) {
      return "result";
    }
    if (await page.getByTestId("run-go-camp").isVisible().catch(() => false)) {
      return "camp";
    }
    await keepRunAdvancing(page);
    await page.waitForTimeout(500);
  }
  throw new Error("Timed out waiting for the run to resolve to camp overlay or result screen");
}

export async function playToResult(page: Page, leaderId = "wayfinder"): Promise<void> {
  await startLeaderRun(page, leaderId);

  for (let wave = 0; wave < RESULT_WAVE_LOOP_MAX; wave += 1) {
    await expect(page.getByTestId("camp-next-wave-button")).toBeEnabled();
    await page.getByTestId("camp-next-wave-button").click();
    await expectScreenVisible(page, "run");
    await keepRunAdvancing(page);

    const resolution = await waitForRunResolution(page);
    if (resolution === "result") {
      await expectScreenVisible(page, "result");
      return;
    }

    await page.getByTestId("run-go-camp").click();
    await expectScreenVisible(page, "camp");
  }

  throw new Error("Run did not reach result within the expected number of wave loops");
}
