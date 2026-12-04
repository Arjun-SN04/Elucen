import { COLLAB_FIELD, type JSONContent } from "@elucen/editor-schema";
import { HocuspocusProvider } from "@hocuspocus/provider";
import type { Server } from "@hocuspocus/server";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { ApiError, type Access, type CollabApi } from "./api";
import { createCollabServer, pageIdOf, type Context } from "./server";

const PAGE = "01934d3e-0000-7000-8000-000000000001";
const users: Record<string, Access> = {
  "token-alice": {
    page_id: PAGE,
    workspace_id: "w1",
    read_only: false,
    user: { id: "alice", name: "Alice", email: "alice@example.com", image: null },
  },
  "token-bob": {
    page_id: PAGE,
    workspace_id: "w1",
    read_only: false,
    user: { id: "bob", name: "Bob", email: "bob@example.com", image: null },
  },
  "token-viewer": {
    page_id: PAGE,
    workspace_id: "w1",
    read_only: true,
    user: { id: "carol", name: null, email: "carol@example.com", image: null },
  },
};

class FakeApi implements CollabApi {
  saves: { yjs_state: string; doc: JSONContent; user_id: string }[] = [];
  stored: { yjs_state: string | null; doc: JSONContent } = {
    yjs_state: null,
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "From the page" }] }] },
  };
  async authorize(token: string, pageId: string): Promise<Access> {
    const access = users[token];
    if (!access || pageId !== PAGE) throw new ApiError(404, "Page not found.");
    return access;
  }
  async load() {
    return this.stored;
  }
  async save(_pageId: string, state: { yjs_state: string; doc: JSONContent; user_id: string }) {
    this.saves.push(state);
    this.stored = { yjs_state: state.yjs_state, doc: state.doc };
  }
}

const quiet = { info: () => {}, error: () => {} };
let server: Server<Context> | null = null;
const providers: HocuspocusProvider[] = [];

afterEach(async () => {
  for (const p of providers.splice(0)) p.destroy();
  await server?.destroy();
  server = null;
});

async function start(api: CollabApi): Promise<string> {
  server = createCollabServer(api, { port: 0, logger: quiet, debounceMs: 50, maxDebounceMs: 200, stopOnSignals: false });
  await server.listen();
  return server.webSocketURL;
}

function connect(url: string, token: string, name = `page:${PAGE}`) {
  const document = new Y.Doc();
  let failed = false;
  const provider = new HocuspocusProvider({
    url,
    name,
    token,
    document,
    onAuthenticationFailed: () => {
      failed = true;
    },
  });
  providers.push(provider);
  return { provider, document, failed: () => failed };
}

async function until(check: () => boolean, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

function text(doc: Y.Doc): string {
  return doc.getXmlFragment(COLLAB_FIELD).toString();
}

function addParagraph(doc: Y.Doc, value: string): void {
  const paragraph = new Y.XmlElement("paragraph");
  paragraph.insert(0, [new Y.XmlText(value)]);
  doc.getXmlFragment(COLLAB_FIELD).push([paragraph]);
}

describe("collab server", () => {
  it("parses document names", () => {
    expect(pageIdOf(`page:${PAGE}`)).toBe(PAGE);
    expect(pageIdOf("page:../../etc")).toBeNull();
    expect(pageIdOf(PAGE)).toBeNull();
  });

  it("seeds from the page JSON, syncs two editors and saves through the API", async () => {
    const api = new FakeApi();
    const url = await start(api);
    const alice = connect(url, "token-alice");
    const bob = connect(url, "token-bob");
    await until(() => alice.provider.isSynced && bob.provider.isSynced);
    expect(text(alice.document)).toContain("From the page");

    addParagraph(alice.document, "Alice typed this");
    addParagraph(bob.document, "Bob typed that");
    await until(() => text(alice.document).includes("Bob typed that") && text(bob.document).includes("Alice typed this"));

    await until(() => api.saves.some((s) => JSON.stringify(s.doc).includes("Bob typed that") && JSON.stringify(s.doc).includes("Alice typed this")));
    const last = api.saves.at(-1)!;
    expect(["alice", "bob"]).toContain(last.user_id);
    // Concurrent inserts at the same spot are ordered by Yjs client id, so either order is right.
    const texts = last.doc.content?.map((n) => n.content?.[0]?.text) ?? [];
    expect(texts[0]).toBe("From the page");
    expect(texts.slice(1).sort()).toEqual(["Alice typed this", "Bob typed that"]);

    // The saved Yjs state reloads to the same document.
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, new Uint8Array(Buffer.from(last.yjs_state, "base64")));
    expect(text(reloaded)).toBe(text(alice.document));
  });

  it("refuses unknown users and documents, and keeps viewers read-only", async () => {
    const api = new FakeApi();
    const url = await start(api);
    const stranger = connect(url, "token-nobody");
    const wrongDoc = connect(url, "token-alice", "secrets");
    await until(() => stranger.failed() && wrongDoc.failed());

    const viewer = connect(url, "token-viewer");
    const editor = connect(url, "token-alice");
    await until(() => viewer.provider.isSynced && editor.provider.isSynced);
    addParagraph(viewer.document, "Viewer edit");
    addParagraph(editor.document, "Editor edit");
    await until(() => api.saves.length > 0 && JSON.stringify(api.saves.at(-1)!.doc).includes("Editor edit"));
    await new Promise((r) => setTimeout(r, 300));
    expect(JSON.stringify(api.saves.at(-1)!.doc)).not.toContain("Viewer edit");
    expect(text(editor.document)).not.toContain("Viewer edit");
  });

  it("shows each person under their verified name in presence", async () => {
    const url = await start(new FakeApi());
    const alice = connect(url, "token-alice");
    const bob = connect(url, "token-bob");
    await until(() => alice.provider.isSynced && bob.provider.isSynced);
    // Alice pretends to be someone else.
    alice.provider.awareness!.setLocalStateField("user", { name: "The CEO", color: "#ff0000" });
    await until(() =>
      [...bob.provider.awareness!.getStates().values()].some((s) => (s.user as { id?: string } | undefined)?.id === "alice"),
    );
    const shown = [...bob.provider.awareness!.getStates().values()]
      .map((s) => s.user as { id: string; name: string; color: string } | undefined)
      .find((u) => u?.id === "alice");
    expect(shown).toEqual({ id: "alice", name: "Alice", color: "#ff0000", image: null });
  });

  it("answers health checks", async () => {
    await start(new FakeApi());
    const resp = await fetch(`${server!.httpURL}/health`);
    expect(await resp.json()).toEqual({ status: "ok" });
  });
});
