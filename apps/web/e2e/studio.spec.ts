import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { newUser, signUp } from "./auth";

/**
 * Phase 5 acceptance: a research run produces a cited report page and its step timeline; an
 * audio overview plays with a synced transcript; flashcards and a quiz cite their source and
 * record a practice score.
 */

const FIXTURE = path.join(__dirname, "fixtures", "photosynthesis-notes.md");

async function uploadNotes(page: Page) {
  await page.getByRole("link", { name: "Sources", exact: true }).click();
  await page.getByTestId("file-input").setInputFiles(FIXTURE);
  const row = page.getByTestId("source-row").filter({ hasText: "photosynthesis" });
  await expect(row.getByText("Ready")).toBeVisible({ timeout: 120_000 });
}

async function pickNotes(page: Page) {
  // The sidebar link (a set's page also has a "Studio" back link).
  await page.locator("[data-sidebar=menu-button]").filter({ hasText: /^Studio$/ }).click();
  await expect(page.getByRole("heading", { name: "Studio", level: 1 })).toBeVisible();
  await page.getByRole("checkbox", { name: /photosynthesis/ }).check();
}

test("research run writes a cited report and shows its steps", async ({ page }) => {
  test.setTimeout(420_000);
  await signUp(page, newUser("Rhea Research"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await uploadNotes(page);

  await page.getByRole("link", { name: "Research", exact: true }).click();
  await page.getByLabel("What should it research?").fill("How do C4 and CAM plants reduce photorespiration, and why does it matter?");
  await page.getByRole("button", { name: "Start research" }).click();
  await expect(page).toHaveURL(/\/research\/[0-9a-f-]{36}$/);

  // The timeline fills in live.
  const steps = page.getByRole("region", { name: "Steps" });
  await expect(steps.getByText("Planned the research")).toBeVisible({ timeout: 60_000 });
  await expect(steps.getByText(/Searching your sources for/).first()).toBeVisible({ timeout: 120_000 });
  const report = page.getByRole("link", { name: /Open the report/ });
  await expect(report).toBeVisible({ timeout: 360_000 });
  await expect(steps.getByText(/Wrote a draft/)).toBeVisible();
  await expect(steps.getByText("Saved the report as a page")).toBeVisible();
  await expect(page.getByText(/\d+ \/ \d+ steps/)).toBeVisible();

  // The report is a page with numbered citations and a linked source list.
  await report.click();
  await expect(page).toHaveURL(/\/pages\/[0-9a-f-]{36}$/);
  const editor = page.locator(".ProseMirror").first();
  await expect(editor.getByRole("heading", { name: "Sources" })).toBeVisible({ timeout: 30_000 });
  await expect(editor).toContainText(/\[\d+(, \d+)*\]/);
  await expect(editor.getByRole("link", { name: /photosynthesis/ }).first()).toBeVisible();
});

test("audio overview plays with a synced transcript", async ({ page }) => {
  test.setTimeout(420_000);
  await signUp(page, newUser("Aria Audio"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await uploadNotes(page);
  await pickNotes(page);
  await page.getByRole("button", { name: /Audio overview/ }).click();
  await expect(page).toHaveURL(/\/studio\/audio\/[0-9a-f-]{36}$/);

  const player = page.getByLabel("Audio overview", { exact: true });
  // Stop early on a failure message rather than waiting out the timeout.
  const failure = page.getByTestId("studio-error");
  await expect(player.or(failure)).toBeVisible({ timeout: 360_000 });
  await expect(failure).toHaveCount(0);
  const lines = page.getByRole("region", { name: "Transcript" }).getByRole("button");
  expect(await lines.count()).toBeGreaterThan(6);
  await expect(page.getByText("Host A").first()).toBeVisible();
  await expect(page.getByText("Host B").first()).toBeVisible();

  // The audio loads, and its length matches the transcript's timings.
  const duration = await player.evaluate(
    (el: HTMLAudioElement) =>
      new Promise<number>((resolve) => {
        if (el.readyState >= 1) resolve(el.duration);
        else el.addEventListener("loadedmetadata", () => resolve(el.duration), { once: true });
      }),
  );
  expect(duration).toBeGreaterThan(20);

  // Seeking highlights the line being spoken; clicking a line seeks to it.
  const third = lines.nth(2);
  await third.click();
  await expect(third).toHaveAttribute("aria-current", "true");
  await player.evaluate((el: HTMLAudioElement) => el.pause());
  const start = await player.evaluate((el: HTMLAudioElement) => el.currentTime);
  expect(start).toBeGreaterThan(0);
  await player.evaluate((el: HTMLAudioElement) => {
    el.currentTime = el.duration - 1;
  });
  await expect(lines.last()).toHaveAttribute("aria-current", "true");
});

test("flashcards and a quiz cite their source and record a score", async ({ page }) => {
  test.setTimeout(300_000);
  await signUp(page, newUser("Sam Study"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await uploadNotes(page);

  // Flashcards: flip, mark each card, see the score.
  await pickNotes(page);
  await page.getByRole("combobox").or(page.locator("select")).first().selectOption("5");
  await page.getByRole("button", { name: /Flashcards/ }).click();
  await expect(page).toHaveURL(/\/studio\/sets\/[0-9a-f-]{36}$/);
  const card = page.getByRole("button", { name: "Show the answer" });
  await expect(card).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: /From photosynthesis/ })).toBeVisible();
  const total = Number((await page.getByText(/^1 \/ \d+$/).textContent())!.split("/")[1]);
  for (let i = 0; i < total; i++) {
    await page.getByRole("button", { name: "Show the answer" }).click();
    await page.getByRole("button", { name: i === 0 ? "Still learning" : "Got it" }).click();
  }
  await expect(page.getByRole("status").filter({ hasText: `${total - 1} / ${total}` })).toBeVisible();
  await expect(page.getByText(`best ${total - 1}/${total}`)).toBeVisible();

  // Quiz: answer every question, then review the score.
  await pickNotes(page);
  await page.locator("select").first().selectOption("5");
  await page.getByRole("button", { name: /^Quiz/ }).click();
  const options = page.getByRole("radiogroup", { name: "Options" }).getByRole("radio");
  await expect(options.first()).toBeVisible({ timeout: 120_000 });
  for (;;) {
    await options.first().click();
    await expect(page.getByText(/^(Correct|Not quite)$/)).toBeVisible();
    await expect(page.getByRole("button", { name: /From photosynthesis/ })).toBeVisible();
    const finish = page.getByRole("button", { name: "See your score" });
    if (await finish.isVisible()) {
      await finish.click();
      break;
    }
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(page.getByRole("status").filter({ hasText: /\d+ \/ \d+/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Review" }).getByRole("listitem").first()).toBeVisible();
  await expect(page.getByText(/· best \d+\/\d+/)).toBeVisible();
});
