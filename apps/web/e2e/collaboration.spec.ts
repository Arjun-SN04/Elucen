import { expect, test, type Page } from "@playwright/test";

import { newUser, signUp, type TestUser } from "./auth";

/**
 * Phase 3 acceptance: two browsers edit the same page at the same time without conflicts,
 * see each other, comment on text, and share the page by public link.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function signIn(page: Page, user: TestUser) {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(/\/w\/[0-9a-f-]{36}/);
}

async function createPage(page: Page, workspaceId: string, title: string): Promise<string> {
  return page.evaluate(
    async ({ api, wid, title }) => {
      const { token } = (await (await fetch("/api/auth/token")).json()) as { token: string };
      const resp = await fetch(`${api}/v1/workspaces/${wid}/pages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      return ((await resp.json()) as { id: string }).id;
    },
    { api: API, wid: workspaceId, title },
  );
}

async function typeAt(page: Page, where: "start" | "end", text: string) {
  const editor = page.getByLabel("Page content");
  await editor.click();
  await page.keyboard.press(where === "start" ? "Control+Home" : "Control+End");
  if (where === "end") await page.keyboard.press("Enter");
  await page.keyboard.type(text, { delay: 15 });
}

/** The page text without live cursor labels. */
async function docText(page: Page): Promise<string> {
  return page.getByLabel("Page content").evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".collaboration-carets__caret").forEach((c) => c.remove());
    return copy.innerText.trim();
  });
}

test("two browsers edit, comment and share one page", async ({ browser }) => {
  const user = newUser("Lena Live");
  const one = await (await browser.newContext()).newPage();
  const two = await (await browser.newContext()).newPage();

  await signUp(one, user);
  await expect(one).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  const workspaceId = new URL(one.url()).pathname.split("/")[2]!;
  const pageId = await createPage(one, workspaceId, "Live notes");
  await signIn(two, user);

  const url = `/w/${workspaceId}/pages/${pageId}`;
  await one.goto(url);
  await two.goto(url);
  for (const p of [one, two]) await expect(p.getByText("Saved", { exact: true })).toBeVisible({ timeout: 20_000 });

  // --- Both type at the same time in different places; each sees the other's text.
  await typeAt(one, "start", "Intro: ");
  await expect(two.getByLabel("Page content")).toContainText("Intro:");
  await Promise.all([
    typeAt(one, "end", "Alpha line from the first browser"),
    typeAt(two, "start", "Beta line from the second browser. "),
  ]);
  for (const p of [one, two]) {
    await expect(p.getByLabel("Page content")).toContainText("Alpha line from the first browser");
    await expect(p.getByLabel("Page content")).toContainText("Beta line from the second browser");
  }
  // No conflicts: both browsers hold exactly the same document.
  await expect.poll(async () => (await docText(one)) === (await docText(two)), { timeout: 10_000 }).toBe(true);
  // Each sees the other (the same person in another browser counts as someone else here).
  await expect(one.getByLabel(/1 other person here/)).toBeVisible();

  // --- Edits are saved: a fresh load shows both lines.
  await expect(one.getByText("Saved", { exact: true })).toBeVisible();
  await one.waitForTimeout(3000); // the collab server saves after a short pause
  await two.reload();
  await expect(two.getByLabel("Page content")).toContainText("Alpha line from the first browser", { timeout: 20_000 });

  // --- Comment on selected text.
  await one.getByText("Alpha line from the first browser").dblclick();
  await one.getByRole("button", { name: "Comment", exact: true }).first().click();
  const panel = one.getByRole("complementary", { name: "Comments" });
  await panel.getByPlaceholder(/Comment on the selected text/).fill("Is this the right wording?");
  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.getByText("Is this the right wording?")).toBeVisible();
  await expect(one.locator(".comment-mark")).toHaveCount(1);
  // The highlight reaches the other browser too.
  await expect(two.locator(".comment-mark")).toHaveCount(1, { timeout: 10_000 });

  // --- Share publicly; the link works without signing in.
  await one.getByRole("button", { name: /^Sharing:/ }).click();
  await one.getByRole("radio", { name: /Anyone with the link/ }).click();
  const link = await one.getByLabel("Public link").inputValue();
  expect(link).toMatch(/\/share\/[A-Za-z0-9_-]{24,}$/);
  await one.waitForTimeout(2500);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.getByRole("heading", { name: "Live notes", level: 1 })).toBeVisible();
  await expect(visitor.getByText("Beta line from the second browser")).toBeVisible();
  await expect(visitor.getByText("Read-only", { exact: false })).toBeVisible();
});
