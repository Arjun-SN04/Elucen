/**
 * The collaboration server. Each page is a Yjs document named `page:<page id>`.
 *
 * - Connecting: the browser sends its Better Auth JWT; the API checks the user may open the
 *   page (viewers and pages in the trash get read-only connections).
 * - Loading: the stored Yjs state, or (for pages never edited live) a document built from the
 *   page's JSON with the shared editor schema.
 * - Saving: debounced; the API gets the Yjs state and the matching JSON, and handles versions,
 *   backlinks and indexing for chat.
 * - Presence: each connection's name and picture come from its verified identity, so nobody can
 *   appear as someone else.
 */
import { pageDocToYDoc, yDocToPageDoc } from "@elucen/editor-schema";
import { Server, type ServerConfiguration } from "@hocuspocus/server";
import * as Y from "yjs";

import { ApiError, type CollabApi, type CollabUser } from "./api";

export interface Context {
  user: CollabUser;
  workspaceId: string;
  pageId: string;
}

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

const PAGE_DOC = /^page:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function pageIdOf(documentName: string): string | null {
  return PAGE_DOC.exec(documentName)?.[1]?.toLowerCase() ?? null;
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const fromBase64 = (text: string) => new Uint8Array(Buffer.from(text, "base64"));

export function createCollabServer(
  api: CollabApi,
  options: { port?: number; logger: Logger; debounceMs?: number; maxDebounceMs?: number } & Partial<
    ServerConfiguration<Context>
  >,
): Server<Context> {
  const { logger, debounceMs = 2_000, maxDebounceMs = 10_000, ...rest } = options;
  return new Server<Context>({
    name: "elucen-collab",
    quiet: true,
    debounce: debounceMs,
    maxDebounce: maxDebounceMs,
    // A document is kept in memory until its pending save has run.
    unloadImmediately: false,
    // Generous for big pages with images (stored as keys, not bytes), small enough to bound
    // memory per unauthenticated socket.
    websocketOptions: { maxPayload: 8 * 1024 * 1024 },
    ...rest,

    async onRequest({ request, response }) {
      if (request.url === "/health") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ status: "ok" }));
        // Stop Hocuspocus's default response.
        throw null;
      }
    },

    async onAuthenticate({ token, documentName, connectionConfig }) {
      const pageId = pageIdOf(documentName);
      if (!pageId || !token) throw new Error("Not allowed.");
      try {
        const access = await api.authorize(token, pageId);
        connectionConfig.readOnly = access.read_only;
        return { user: access.user, workspaceId: access.workspace_id, pageId } satisfies Context;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status >= 500) {
          logger.error("authorize_failed", { pageId, error: String(error) });
        }
        throw new Error("Not allowed.");
      }
    },

    async onLoadDocument({ documentName, document }) {
      const pageId = pageIdOf(documentName);
      if (!pageId) throw new Error("Unknown document.");
      const stored = await api.load(pageId);
      const update = stored.yjs_state
        ? fromBase64(stored.yjs_state)
        : Y.encodeStateAsUpdate(pageDocToYDoc(stored.doc));
      Y.applyUpdate(document, update);
      return document;
    },

    async onStoreDocument({ documentName, document, lastContext }) {
      const pageId = pageIdOf(documentName);
      if (!pageId || !lastContext?.user) return;
      try {
        await api.save(pageId, {
          yjs_state: toBase64(Y.encodeStateAsUpdate(document)),
          doc: yDocToPageDoc(document),
          user_id: lastContext.user.id,
        });
      } catch (error) {
        // The edits stay in memory (and in the browsers); the next change retries the save.
        logger.error("save_failed", { pageId, error: String(error) });
      }
    },

    async beforeHandleAwareness({ states, context }) {
      if (!context?.user) return;
      for (const state of states.values()) {
        const shown = (state.user ?? {}) as Record<string, unknown>;
        state.user = {
          color: typeof shown.color === "string" ? shown.color.slice(0, 32) : "#6366f1",
          id: context.user.id,
          name: context.user.name || context.user.email,
          image: context.user.image,
        };
      }
    },
  });
}
