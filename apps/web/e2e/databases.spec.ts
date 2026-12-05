import { expect, test, type Page } from "@playwright/test";

import { newUser, signUp } from "./auth";

/**
 * Phase 4 acceptance: a "Papers" database fills an AI "Summary" column for 20 rows with
 * progress, and "show high-priority items due this week" returns the right rows.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type Json = Record<string, unknown>;

/** Call the API as the signed-in user. */
async function call(page: Page, method: string, path: string, body?: unknown): Promise<Json> {
  return page.evaluate(
    async ({ api, method, path, body }) => {
      const { token } = (await (await fetch("/api/auth/token")).json()) as { token: string };
      const resp = await fetch(`${api}/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!resp.ok) throw new Error(`${method} ${path}: ${resp.status} ${await resp.text()}`);
      return resp.status === 204 ? {} : ((await resp.json()) as Record<string, unknown>);
    },
    { api: API, method, path, body },
  );
}

function iso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function propId(db: Json, name: string): string {
  return (db.properties as { id: string; name: string }[]).find((p) => p.name === name)!.id;
}

test.describe("tracker", () => {
  // Wide enough for every board column: a drag that has to scroll the board first would start
  // on whichever card slid under the pointer.
  test.use({ viewport: { width: 1920, height: 1080 } });

test("create a tracker, use board and calendar, and ask it a question", async ({ page }) => {
  await signUp(page, newUser("Dana Base"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  const wid = new URL(page.url()).pathname.split("/")[2]!;

  // Create from the sidebar: + → Database → Project tracker.
  await page.getByRole("button", { name: "New page" }).click();
  await page.getByRole("menuitem", { name: "Database" }).click();
  await page.getByRole("button", { name: /Project tracker/ }).click();
  await page.waitForURL(/\/pages\/[0-9a-f-]{36}$/);
  const dbid = page.url().split("/").at(-1)!;
  await expect(page.getByRole("tab", { name: "Board" })).toBeVisible();

  const db = await call(page, "GET", `/workspaces/${wid}/databases/${dbid}`);
  const [priority, due, status] = [propId(db, "Priority"), propId(db, "Due"), propId(db, "Status")];
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const inTwoWeeks = new Date(today);
  inTwoWeeks.setDate(today.getDate() + 14);
  for (const [title, p, d, s] of [
    ["Fix the login bug", "High", iso(monday), "In progress"],
    ["Update the docs", "Low", iso(today), "Not started"],
    ["Plan the launch party", "High", iso(inTwoWeeks), "Not started"],
  ] as const) {
    await call(page, "POST", `/workspaces/${wid}/databases/${dbid}/rows`, { title, values: { [priority]: p, [due]: d, [status]: s } });
  }
  await page.reload();

  // Board: drag a card to another column; the status changes.
  const board = page.getByRole("list", { name: /grouped by Status/ });
  const card = board.getByRole("listitem").filter({ hasText: "Update the docs" }).last();
  await expect(card).toBeVisible();
  const done = board.locator("section").filter({ hasText: /^Done/ });
  await card.dragTo(done);
  await expect(done.getByText("Update the docs")).toBeVisible();
  await expect
    .poll(async () => {
      const rows = (await call(page, "POST", `/workspaces/${wid}/databases/${dbid}/query`, {})).rows as { title: string; values: Json }[];
      return rows.find((r) => r.title === "Update the docs")?.values[status];
    })
    .toBe((db.properties as { id: string; config: { options: { id: string; name: string }[] } }[]).find((p) => p.id === status)!.config.options.find((o) => o.name === "Done")!.id);

  // Table: inline title edit.
  await page.getByRole("tab", { name: "Table" }).click();
  const title = page.getByRole("textbox", { name: "Row title" }).first();
  await expect(title).toHaveValue("Fix the login bug");

  // Calendar: this month shows the rows due this month.
  await page.getByRole("tab", { name: "Calendar" }).click();
  await expect(page.getByRole("grid").getByText("Update the docs")).toBeVisible();

  // Ask your database.
  await page.getByRole("tab", { name: "Table" }).click();
  await page.getByLabel("Ask your database").fill("show high-priority items due this week");
  await page.getByLabel("Ask your database").press("Enter");
  const banner = page.getByRole("status").filter({ hasText: "show high-priority items due this week" });
  await expect(banner).toBeVisible({ timeout: 60_000 });
  await expect(banner).toContainText("1 row");
  const titles = page.getByRole("textbox", { name: "Row title" });
  await expect(titles).toHaveCount(1);
  await expect(titles.first()).toHaveValue("Fix the login bug");
  await banner.getByRole("button", { name: "Clear" }).click();
  await expect(titles).toHaveCount(3);

  // A row opens as a page with its properties.
  await page.goto(`/w/${wid}/pages/${((await call(page, "POST", `/workspaces/${wid}/databases/${dbid}/query`, {})).rows as { id: string }[])[0]!.id}`);
  await expect(page.getByRole("region", { name: "Properties" })).toContainText("Priority");
});
});

test("a Papers database fills its AI Summary column for 20 rows with progress", async ({ page }) => {
  test.setTimeout(240_000);
  await signUp(page, newUser("Pia Papers"));
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  const wid = new URL(page.url()).pathname.split("/")[2]!;

  const db = await call(page, "POST", `/workspaces/${wid}/databases`, { template: "papers" });
  const dbid = (db.page as { id: string }).id;
  const [authors, year] = [propId(db, "Authors"), propId(db, "Year")];
  const summary = propId(db, "Summary");
  for (let i = 1; i <= 20; i++) {
    await call(page, "POST", `/workspaces/${wid}/databases/${dbid}/rows`, {
      title: `Paper ${String(i).padStart(2, "0")}: attention and memory in small networks`,
      values: { [authors]: `Researcher ${i}`, [year]: 2000 + i },
    });
  }
  await page.goto(`/w/${wid}/pages/${dbid}`);
  await expect(page.getByRole("textbox", { name: "Row title" })).toHaveCount(20);

  // Fill from the column menu; progress shows in the header until every cell is filled.
  await page.getByRole("button", { name: "Summary column options" }).click();
  await page.getByRole("button", { name: "Refill all" }).click();
  await expect(page.getByText(/Filling 20 cells/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect
    .poll(
      async () => {
        const rows = (await call(page, "POST", `/workspaces/${wid}/databases/${dbid}/query`, {})).rows as { values: Json }[];
        return rows.filter((r) => typeof r.values[summary] === "string" && (r.values[summary] as string).length > 0).length;
      },
      { timeout: 180_000, intervals: [2000] },
    )
    .toBe(20);
  // The table shows the filled cells without a reload.
  await expect(page.getByRole("button", { name: /^Edit Summary of Paper/ }).filter({ hasText: /\S/ })).toHaveCount(20, { timeout: 30_000 });
  const fresh = await call(page, "GET", `/workspaces/${wid}/databases/${dbid}`);
  const run = (fresh.properties as { id: string; config: { run?: { status: string; done: number } } }[]).find((p) => p.id === summary)!.config.run;
  expect(run).toMatchObject({ status: "done", done: 20 });
});
