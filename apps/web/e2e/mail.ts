import { expect } from "@playwright/test";

const MAILPIT_URL = process.env.MAILPIT_URL ?? "http://localhost:8025";

interface MailpitSummary {
  ID: string;
  Created: string;
}

/** Wait for the newest email to `to` and return the first link matching `pattern`. */
export async function waitForLink(to: string, pattern: RegExp): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
        if (!search.ok) return undefined;
        const { messages } = (await search.json()) as { messages: MailpitSummary[] };
        for (const summary of messages) {
          const msg = await fetch(`${MAILPIT_URL}/api/v1/message/${summary.ID}`);
          const { Text } = (await msg.json()) as { Text: string };
          const match = Text.match(pattern);
          if (match) {
            link = match[0];
            return link;
          }
        }
        return undefined;
      },
      { timeout: 20_000, message: `email to ${to} matching ${pattern}` },
    )
    .toBeTruthy();
  return link!;
}
