import { describe, expect, it } from "vitest";

import {
  changePasswordSchema,
  fileProblem,
  inviteSchema,
  linkSchema,
  resetPasswordSchema,
  safeNext,
  signUpSchema,
} from "./schemas";

describe("safeNext", () => {
  it("allows same-site paths", () => {
    expect(safeNext("/invite/abc")).toBe("/invite/abc");
    expect(safeNext("/w/1?x=2")).toBe("/w/1?x=2");
  });

  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", null, undefined])(
    "rejects %s",
    (value) => {
      expect(safeNext(value)).toBe("/app");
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

describe("sources", () => {
  it("validates links", () => {
    expect(linkSchema.safeParse({ url: "https://example.com/a" }).success).toBe(true);
    expect(linkSchema.safeParse({ url: "example.com" }).success).toBe(false);
    expect(linkSchema.safeParse({ url: "javascript:alert(1)" }).success).toBe(false);
  });

  it("explains unsupported files", () => {
    expect(fileProblem({ name: "notes.MD", size: 10 })).toBeNull();
    expect(fileProblem({ name: "photo.png", size: 10 })).toMatch(/upload a document/);
    expect(fileProblem({ name: "deck.PPTX", size: 10 })).toBeNull();
    expect(fileProblem({ name: "talk.mp3", size: 30 * 1024 * 1024 })).toMatch(/limit for recordings/);
    expect(fileProblem({ name: "big.pdf", size: 60 * 1024 * 1024 }, 50)).toMatch(/larger than 50 MB/);
    expect(fileProblem({ name: "empty.txt", size: 0 })).toMatch(/empty/);
  });
});

describe("password schemas", () => {
  it("requires matching new passwords", () => {
    expect(resetPasswordSchema.safeParse({ password: "long-enough-1", confirm: "long-enough-1" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ password: "long-enough-1", confirm: "different" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ password: "short", confirm: "short" }).success).toBe(false);
  });

  it("rejects reusing the current password", () => {
    const same = { current: "old-password-1", password: "old-password-1", confirm: "old-password-1" };
    expect(changePasswordSchema.safeParse(same).success).toBe(false);
    expect(changePasswordSchema.safeParse({ ...same, password: "new-password-2", confirm: "new-password-2" }).success).toBe(true);
  });
});
