import { describe, expect, it } from "vitest";

import { inviteSchema, safeNext, signUpSchema } from "./schemas";

describe("safeNext", () => {
  it("allows same-site paths", () => {
    expect(safeNext("/invite/abc")).toBe("/invite/abc");
    expect(safeNext("/w/1?x=2")).toBe("/w/1?x=2");
  });

  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", null, undefined])(
    "rejects %s",
    (value) => {
      expect(safeNext(value)).toBe("/");
    },
  );
});

describe("form schemas", () => {
  it("validates invitations", () => {
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "editor" }).success).toBe(true);
    expect(inviteSchema.safeParse({ email: "nope", role: "editor" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "a@b.co", role: "owner" }).success).toBe(false);
  });

  it("requires an 8+ character password on sign-up", () => {
    expect(signUpSchema.safeParse({ name: "A", email: "a@b.co", password: "short" }).success).toBe(false);
    expect(signUpSchema.safeParse({ name: "A", email: "a@b.co", password: "long-enough" }).success).toBe(true);
  });
});
