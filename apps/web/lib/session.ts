
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "./auth";

/** The signed-in session on the server, or null. Reads the JWT cookie cache when it's fresh. */
export async function getServerSession() {
  try {
    return await auth.api.getSession({ headers: await headers() });
  } catch {
    return null;
  }
}

/** Sign-in and sign-up pages call this so a signed-in visitor goes straight on to the app. */
export async function redirectIfSignedIn(next: string): Promise<void> {
  if (await getServerSession()) redirect(next);
}
