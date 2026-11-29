import { expect, type Page } from "@playwright/test";

import { waitForLink } from "./mail";

export interface TestUser {
  name: string;
  email: string;
  password: string;
}

export function newUser(name: string): TestUser {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { name, email: `${name.split(" ")[0]!.toLowerCase()}-${id}@example.com`, password: "correct-horse-battery" };
}

/** Sign up, completing email verification through Mailpit when it's required. */
export async function signUp(page: Page, user: TestUser, startUrl = "/sign-up") {
  await page.goto(startUrl);
  await page.getByLabel("Name").fill(user.name);
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname !== "/sign-up");

  // With REQUIRE_EMAIL_VERIFICATION=false the user is signed in straight away.
  if (new URL(page.url()).pathname !== "/verify-email") return;
  await expect(page.getByText("Check your inbox")).toBeVisible();
  const link = await waitForLink(user.email, /https?:\/\/\S+\/api\/auth\/verify-email\?token=\S+/);
  await page.goto(link);
}

