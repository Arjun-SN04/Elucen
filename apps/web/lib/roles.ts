import type { Schemas } from "@elucen/api-client";

export type Role = Schemas["Role"];

export const ROLES: readonly Role[] = ["owner", "admin", "editor", "viewer"];

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Full control, including billing and deleting the workspace.",
  admin: "Manage members and workspace settings.",
  editor: "Add sources and edit pages.",
  viewer: "Read and chat with sources.",
};

export function atLeast(role: Role, minimum: Role): boolean {
  return RANK[role] >= RANK[minimum];
}

/** Mirrors the API rules (apps/api/app/services/members.py); the API is the authority. */
export function canManageMember(actor: Role, target: Role): boolean {
  if (actor === "owner") return true;
  return atLeast(actor, "admin") && RANK[target] < RANK[actor];
}

/** Roles the actor may assign to someone. */
export function assignableRoles(actor: Role): Role[] {
  if (actor === "owner") return [...ROLES];
  if (actor === "admin") return ["admin", "editor", "viewer"];
  return [];
}

/** Roles the actor may invite with (never owner). */
export function invitableRoles(actor: Role): Exclude<Role, "owner">[] {
  return assignableRoles(actor).filter((r): r is Exclude<Role, "owner"> => r !== "owner");
}
