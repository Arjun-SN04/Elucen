import path from "node:path";

import { expect, test } from "@playwright/test";

import { newUser, signUp } from "./auth";

/**
 * Phase 6 acceptance: analytics shows questions, cited sources and unanswered questions; an eval
 * run answers a set of questions and produces Ragas scores.
 */

const FIXTURE = path.join(__dirname, "fixtures", "photosynthesis-notes.md");

test("analytics and an eval run with scores", async ({ page }) => {
  test.setTimeout(600_000);
  await signUp(page, newUser("Ines Insights"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);

  await page.getByRole("link", { name: "Sources", exact: true }).click();
  await page.getByTestId("file-input").setInputFiles(FIXTURE);
  const row = page.getByTestId("source-row").filter({ hasText: "photosynthesis" });
  await expect(row.getByText("Ready")).toBeVisible({ timeout: 120_000 });

  // Two questions: one the notes answer, one they can't.
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  // New chats start in general chat; answer from the sources instead.
  await page.getByRole("switch", { name: "Use your sources" }).check();
  await page.getByLabel("Question", { exact: true }).fill("What does chlorophyll absorb?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("assistant-message").last()).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });
  await page.getByLabel("Question", { exact: true }).fill("Who won the 1998 football world cup?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("user-message")).toHaveCount(2);
  await expect(page.getByTestId("assistant-message").last()).toHaveAttribute("aria-busy", "false", { timeout: 90_000 });

  // --- Analytics
  await page.locator("[data-sidebar=menu-button]").filter({ hasText: /^Analytics$/ }).click();
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
  await expect(page.getByText("Questions per day")).toBeVisible();
  await expect(page.getByRole("link", { name: /photosynthesis/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Who won the 1998 football world cup?")).toBeVisible();

  // --- Evals
  await page.locator("[data-sidebar=menu-button]").filter({ hasText: /^Evals$/ }).click();
  await page.getByLabel("New eval set name").fill("Photosynthesis basics");
  await page.getByRole("button", { name: "Create set" }).click();
  await expect(page).toHaveURL(/\/evals\/[0-9a-f-]{36}$/);
  await page.getByLabel("New questions").fill(
    [
      "What does chlorophyll absorb? | Chlorophyll absorbs mostly red and blue light.",
      "Why do C4 plants have less photorespiration?",
    ].join("\n"),
  );
  await page.getByRole("button", { name: "Add 2 questions" }).click();
  await expect(page.getByText("2 questions", { exact: true })).toBeVisible();

  await page.getByLabel("Run label").fill("baseline");
  await page.getByRole("button", { name: "Run eval" }).click();
  await page.getByRole("tab", { name: "Runs" }).click();
  const results = page.getByText("baseline results");
  await expect(results).toBeVisible({ timeout: 30_000 });
  // Scores appear once the run finishes.
  const runRow = page.getByRole("row").filter({ hasText: "baseline" });
  await expect(runRow.getByText(/Running|Queued/)).toHaveCount(0, { timeout: 480_000 });
  await expect(runRow.getByRole("cell").filter({ hasText: /^[01]\.\d\d$/ }).first()).toBeVisible();
  await expect(page.getByText(/Answer and \d+ passages/).first()).toBeVisible();
});
