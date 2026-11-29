import { describe, expect, it } from "vitest";

import { assignableRoles, atLeast, canManageMember, invitableRoles } from "./roles";

describe("roles", () => {
  it("orders roles owner > admin > editor > viewer", () => {
    expect(atLeast("owner", "admin")).toBe(true);
    expect(atLeast("admin", "admin")).toBe(true);
    expect(atLeast("editor", "admin")).toBe(false);
    expect(atLeast("viewer", "viewer")).toBe(true);
  });

  it("lets owners manage anyone and admins only lower roles", () => {
    expect(canManageMember("owner", "owner")).toBe(true);
    expect(canManageMember("admin", "editor")).toBe(true);
    expect(canManageMember("admin", "viewer")).toBe(true);
    expect(canManageMember("admin", "admin")).toBe(false);
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("editor", "viewer")).toBe(false);
  });

  it("never offers the owner role for invitations", () => {
    expect(invitableRoles("owner")).toEqual(["admin", "editor", "viewer"]);
    expect(invitableRoles("admin")).toEqual(["admin", "editor", "viewer"]);
    expect(invitableRoles("editor")).toEqual([]);
  });

  it("only owners can assign owner", () => {
    expect(assignableRoles("owner")).toContain("owner");
    expect(assignableRoles("admin")).not.toContain("owner");
  });
});
