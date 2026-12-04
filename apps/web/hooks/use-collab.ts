"use client";

import { HocuspocusProvider, WebSocketStatus } from "@hocuspocus/provider";
import { useEffect, useState } from "react";
import * as Y from "yjs";

import { getApiToken } from "@/lib/api";
import { COLLAB_URL } from "@/lib/collab";

export interface Collaborator {
  clientId: number;
  id: string;
  name: string;
  color: string;
  image: string | null;
}

export type CollabStatus = "connecting" | "synced" | "saving" | "offline" | "denied";

export interface CollabSession {
  provider: HocuspocusProvider;
  ydoc: Y.Doc;
  status: CollabStatus;
  /** True once the first sync finished: the document now holds the page. */
  ready: boolean;
  /** Other people on the page right now (one entry per person). */
  others: Collaborator[];
}

/** A live connection to the collaboration server for one page, or null when live editing is off. */
export function useCollab(pageId: string, enabled: boolean): CollabSession | null {
  const [session, setSession] = useState<{ provider: HocuspocusProvider; ydoc: Y.Doc } | null>(null);
  const [status, setStatus] = useState<CollabStatus>("connecting");
  const [ready, setReady] = useState(false);
  const [others, setOthers] = useState<Collaborator[]>([]);

  useEffect(() => {
    if (!enabled || !COLLAB_URL) return;
    const ydoc = new Y.Doc();
    let unsynced = 0;
    let connected = false;
    let synced = false;
    const update = () => setStatus(!connected ? (synced ? "offline" : "connecting") : unsynced > 0 ? "saving" : "synced");

    const provider = new HocuspocusProvider({
      url: COLLAB_URL,
      name: `page:${pageId}`,
      document: ydoc,
      // A fresh JWT for every (re)connection.
      token: async () => (await getApiToken()) ?? "",
      onStatus: ({ status: s }) => {
        connected = s === WebSocketStatus.Connected;
        update();
      },
      onSynced: ({ state }) => {
        if (state) {
          synced = true;
          setReady(true);
        }
        update();
      },
      onUnsyncedChanges: ({ number }) => {
        unsynced = number;
        update();
      },
      onAuthenticationFailed: () => setStatus("denied"),
      onAwarenessChange: ({ states }) => {
        const seen = new Map<string, Collaborator>();
        for (const state of states) {
          const user = state.user as { id?: string; name?: string; color?: string; image?: string | null } | undefined;
          if (!user?.id || state.clientId === ydoc.clientID) continue;
          seen.set(user.id, {
            clientId: state.clientId,
            id: user.id,
            name: user.name ?? "Someone",
            color: user.color ?? "#6366f1",
            image: user.image ?? null,
          });
        }
        setOthers([...seen.values()]);
      },
    });
    setSession({ provider, ydoc });
    return () => {
      provider.destroy();
      ydoc.destroy();
      setSession(null);
      setReady(false);
      setOthers([]);
      setStatus("connecting");
    };
  }, [pageId, enabled]);

  if (!session) return null;
  return { ...session, status, ready, others };
}
