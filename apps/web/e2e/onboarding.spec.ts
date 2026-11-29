import { expect, test, type Page } from "@playwright/test";

import { waitForLink } from "./mail";

/**
 * Phase 0 acceptance: a new user signs up, gets a workspace, invites a second
 * user who accepts and sees the workspace.
 */

const run = Date.now().toString(36);
const alice = { name: "Alice Example", email: `alice-${run}@example.com`, password: "correct-horse-battery" };
const bob = { name: "Bob Example", email: `bob-${run}@example.com`, password: "correct-horse-battery" };

async function signUp(page: Page, user: typeof alice, startUrl = "/sign-up") {
  await page.goto(startUrl);
  await page.getByLabel("Name").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname !== "/sign-up");

  // With REQUIRE_EMAIL_VERIFICATION=false the user is signed in straight away.
  if (new URL(page.url()).pathname !== "/verify-email") return;
  await expect(page.getByText("Check your inbox")).toBeVisible();
  const link = await waitForLink(user.email, /https?:\/\/\S+\/api\/auth\/verify-email\?token=\S+/);
  await page.goto(link);
}

test("sign up, get a workspace, invite a teammate who accepts", async ({ browser }) => {
  // --- Alice signs up and lands in her personal workspace.
  const aliceCtx = await browser.newContext();
  const a = await aliceCtx.newPage();
  await signUp(a, alice);
  await expect(a).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
  await expect(a.getByRole("heading", { name: "Alice Example's workspace" })).toBeVisible();
  const workspaceUrl = a.url();

  // --- Alice invites Bob as an editor.
  await a.getByRole("link", { name: "Members" }).click();
  await a.getByRole("button", { name: "Invite people" }).click();
  await a.getByLabel("Email").fill(bob.email);
  await a.getByRole("button", { name: "Send invite" }).click();
  await expect(a.getByText(`Invitation sent to ${bob.email}`)).toBeVisible();
  await expect(a.getByText("Pending invitations")).toBeVisible();

  // --- Bob opens the invite link, creates an account (verifying it if required), accepts.
  const inviteLink = await waitForLink(bob.email, /https?:\/\/\S+\/invite\/[A-Za-z0-9_-]+/);
  const invitePath = new URL(inviteLink).pathname;
  const bobCtx = await browser.newContext();
  const b = await bobCtx.newPage();
  await b.goto(invitePath);
  await expect(b).toHaveURL(/\/sign-in\?next=/);
  await b.getByRole("link", { name: "Create an account" }).click();
  await expect(b).toHaveURL(/\/sign-up\?next=/);
  await signUp(b, bob, b.url());

  await expect(b).toHaveURL(new RegExp(`${invitePath}$`));
  await expect(b.getByRole("heading", { name: "Join Alice Example's workspace" })).toBeVisible();
  await b.getByRole("button", { name: "Accept invitation" }).click();
  await expect(b).toHaveURL(workspaceUrl);
  await expect(b.getByRole("heading", { name: "Alice Example's workspace" })).toBeVisible();
  await expect(b.getByText("You're an editor in this workspace.")).toBeVisible();

  // --- Alice sees Bob in the member list.
  await a.reload();
  await expect(a.getByRole("cell", { name: /Bob Example/ })).toBeVisible();

  await aliceCtx.close();
  await bobCtx.close();
});
