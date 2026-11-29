"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { Schemas } from "@/lib/api";

const WorkspaceContext = createContext<Schemas["WorkspaceOut"] | null>(null);

export function WorkspaceProvider({
  workspace,
  children,
}: {
  workspace: Schemas["WorkspaceOut"];
  children: ReactNode;
}) {
  return <WorkspaceContext.Provider value={workspace}>{children}</WorkspaceContext.Provider>;
}

/** The current workspace (including the caller's role). Only valid inside `/w/[workspaceId]`. */
export function useCurrentWorkspace(): Schemas["WorkspaceOut"] {
  const ws = useContext(WorkspaceContext);
  if (!ws) throw new Error("useCurrentWorkspace must be used inside a WorkspaceProvider");
  return ws;
}
