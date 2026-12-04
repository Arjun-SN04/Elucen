import { describe, expect, it } from "vitest";

import { diffLines } from "./diff";

describe("diffLines", () => {
  it("marks added, removed and unchanged lines in order", () => {
    expect(diffLines("a\nb\nc", "a\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "same", text: "c" },
      { kind: "added", text: "d" },
    ]);
  });

  it("handles identical and empty texts", () => {
    expect(diffLines("x", "x")).toEqual([{ kind: "same", text: "x" }]);
    expect(diffLines("", "new")).toEqual([
      { kind: "removed", text: "" },
      { kind: "added", text: "new" },
    ]);
  });

  it("falls back to whole-text comparison for very long inputs", () => {
    const long = Array.from({ length: 5 }, (_, i) => `line ${i}`).join("\n");
    const result = diffLines(long, "short", 3);
    expect(result.filter((l) => l.kind === "removed")).toHaveLength(5);
    expect(result.at(-1)).toEqual({ kind: "added", text: "short" });
  });
});
