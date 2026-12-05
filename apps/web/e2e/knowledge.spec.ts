import path from "node:path";

import { expect, test } from "@playwright/test";

import { newUser, signUp } from "./auth";

/**
 * Phase 1 acceptance: sign up -> upload a PDF -> it reaches "Ready" with progress -> ask a
 * question -> the streamed answer cites the PDF -> the citation opens the right page.
 *
 * The fixture PDF has 12 pages; page N contains the unique word MarkerNNN. CI runs the API
 * with LLM_FAKE=true, so answers (and the cited page) are deterministic.
 */

const FIXTURE = path.join(__dirname, "fixtures", "field-guide.pdf");

test("upload a PDF, ask a question and open the cited page", async ({ page }) => {
  await signUp(page, newUser("Rosa Researcher"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);

  // --- Upload the PDF and wait until it has been processed.
  await page.getByRole("link", { name: "Sources", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sources", level: 1 })).toBeVisible();
  await page.getByTestId("file-input").setInputFiles(FIXTURE);
  const row = page.getByTestId("source-row").filter({ hasText: "field-guide" });
  await expect(row).toBeVisible();
  await expect(row.getByText("Ready")).toBeVisible({ timeout: 90_000 });

  // --- The source page shows its details and extracted text.
  await row.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "field-guide", level: 1 })).toBeVisible();
  await expect(page.getByText("Marker003 appears only here.").first()).toBeVisible();

  // --- Ask a question from the chat page.
  await page.getByRole("link", { name: "Chat", exact: true }).click();
  // New chats start in general chat; answer from the sources instead.
  await page.getByRole("switch", { name: "Use your sources" }).check();
  await expect(page.getByText("What would you like to know from your sources?")).toBeVisible();
  await page.getByLabel("Question", { exact: true }).fill("Which page mentions Marker007?");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("user-message")).toHaveText("Which page mentions Marker007?");
  const answer = page.getByTestId("assistant-message").last();
  await expect(answer).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
  const pill = answer.getByTestId("citation-pill").first();
  await expect(pill).toBeVisible();
  await expect(answer.getByRole("list", { name: "Sources cited" })).toContainText("field-guide");

  // --- The citation opens the PDF at the page it came from.
  await pill.click();
  const viewer = page.getByTestId("source-viewer");
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId("pdf-page-indicator")).toHaveText("Page 7 of 12", { timeout: 30_000 });
  await expect(viewer.locator("mark.pdf-hit").first()).toBeVisible();

  // --- The conversation is saved and listed.
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Conversations" }).first()).toContainText(
    "Which page mentions Marker007?",
  );
  await expect(page.getByTestId("assistant-message").last().getByTestId("citation-pill").first()).toBeVisible();
});

test("a question the sources can't answer says so", async ({ page }) => {
  await signUp(page, newUser("Nadia Nosources"));
  await page.getByRole("link", { name: "Sources", exact: true }).click();
  await page.getByTestId("file-input").setInputFiles(FIXTURE);
  await expect(page.getByTestId("source-row").getByText("Ready")).toBeVisible({ timeout: 90_000 });

  await page.getByRole("link", { name: "Chat", exact: true }).click();
  await page.getByRole("switch", { name: "Use your sources" }).check();
  await page.getByLabel("Question", { exact: true }).fill("What does the field guide say about zebras playing the xylophone?");
  await page.keyboard.press("Enter");
  const answer = page.getByTestId("assistant-message").last();
  await expect(answer).toHaveAttribute("aria-busy", "false", { timeout: 60_000 });
  // The model words it its own way; the prompt asks for this phrase.
  await expect(answer).toContainText(/couldn.t find (this|that|anything)/i);
});
