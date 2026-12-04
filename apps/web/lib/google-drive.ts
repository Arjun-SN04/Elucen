/**
 * Google Drive file picking in the browser: Google Identity Services gives a short-lived
 * access token with the `drive.file` scope, and Google Picker lets the user choose files.
 * With `drive.file`, the token can only read the files picked here. The API fetches them
 * once and forgets the token.
 *
 * Off unless NEXT_PUBLIC_GOOGLE_CLIENT_ID, NEXT_PUBLIC_GOOGLE_API_KEY and
 * NEXT_PUBLIC_GOOGLE_APP_ID (the Cloud project number) are set. See docs/DEPLOY.md.
 */

export const GOOGLE_DRIVE = {
  clientId: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "",
  apiKey: process.env.NEXT_PUBLIC_GOOGLE_API_KEY ?? "",
  appId: process.env.NEXT_PUBLIC_GOOGLE_APP_ID ?? "",
};
export const GOOGLE_DRIVE_ENABLED = Boolean(GOOGLE_DRIVE.clientId && GOOGLE_DRIVE.apiKey && GOOGLE_DRIVE.appId);

const SCOPE = "https://www.googleapis.com/auth/drive.file";
// What the picker offers: Google Docs, Sheets and Slides, plus the file types Elucen reads.
export const DRIVE_MIME_TYPES = [
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.google-apps.presentation",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/epub+zip",
  "text/plain",
  "text/markdown",
  "text/csv",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "video/mp4",
].join(",");

/* Minimal typings for the parts of the Google libraries used here. */
interface TokenResponse {
  access_token?: string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}
interface PickerDoc {
  id: string;
  name?: string;
}
interface PickerResponse {
  action: string;
  docs?: PickerDoc[];
}
interface GoogleGlobal {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type: string }) => void;
      }): TokenClient;
    };
  };
  picker: {
    Action: { PICKED: string; CANCEL: string };
    Feature: { MULTISELECT_ENABLED: string; SUPPORT_DRIVES: string };
    ViewId: { DOCS: string };
    DocsView: new (viewId?: string) => { setMimeTypes(m: string): unknown; setIncludeFolders(b: boolean): unknown };
    PickerBuilder: new () => PickerBuilder;
  };
}
interface PickerBuilder {
  addView(view: unknown): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setMaxItems(n: number): PickerBuilder;
  setTitle(t: string): PickerBuilder;
  setCallback(cb: (r: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(v: boolean): void };
}
declare global {
  interface Window {
    google?: GoogleGlobal;
    gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void };
  }
}

const scripts = new Map<string, Promise<void>>();

function loadScript(src: string): Promise<void> {
  let pending = scripts.get(src);
  if (!pending) {
    pending = new Promise<void>((resolve, reject) => {
      const el = document.createElement("script");
      el.src = src;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        scripts.delete(src);
        reject(new Error("Couldn't load Google Drive. Check your connection and try again."));
      };
      document.head.appendChild(el);
    });
    scripts.set(src, pending);
  }
  return pending;
}

async function loadGoogle(): Promise<GoogleGlobal> {
  await Promise.all([loadScript("https://accounts.google.com/gsi/client"), loadScript("https://apis.google.com/js/api.js")]);
  await new Promise<void>((resolve, reject) =>
    window.gapi!.load("picker", { callback: resolve, onerror: () => reject(new Error("Couldn't load Google Picker.")) }),
  );
  return window.google!;
}

function requestToken(google: GoogleGlobal): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_DRIVE.clientId,
      scope: SCOPE,
      callback: (r) => (r.access_token ? resolve(r.access_token) : reject(new Error("Google didn't allow access."))),
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "cancelled" : "Google sign-in failed.")),
    });
    client.requestAccessToken({ prompt: "" });
  });
}

export interface PickedFiles {
  accessToken: string;
  files: { id: string; name: string }[];
}

/** Ask Google for access and show the picker. Null when the user cancels. */
export async function pickDriveFiles(maxItems = 20): Promise<PickedFiles | null> {
  const google = await loadGoogle();
  let accessToken: string;
  try {
    accessToken = await requestToken(google);
  } catch (error) {
    if (error instanceof Error && error.message === "cancelled") return null;
    throw error;
  }
  const view = new google.picker.DocsView(google.picker.ViewId.DOCS);
  view.setMimeTypes(DRIVE_MIME_TYPES);
  view.setIncludeFolders(true);
  return new Promise((resolve) => {
    new google.picker.PickerBuilder()
      .addView(view)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .enableFeature(google.picker.Feature.SUPPORT_DRIVES)
      .setMaxItems(maxItems)
      .setTitle("Choose files to add to Elucen")
      .setOAuthToken(accessToken)
      .setDeveloperKey(GOOGLE_DRIVE.apiKey)
      .setAppId(GOOGLE_DRIVE.appId)
      .setCallback((r) => {
        if (r.action === google.picker.Action.PICKED) {
          resolve({ accessToken, files: (r.docs ?? []).map((d) => ({ id: d.id, name: d.name ?? "File" })) });
        } else if (r.action === google.picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}
