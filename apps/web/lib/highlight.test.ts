import { describe, expect, it } from "vitest";

import { findQuote, inPassage, normalizeText, splitAtRange } from "./highlight";

describe("highlight", () => {
  const passage = normalizeText("The Calvin cycle\n  in the stroma uses that energy.");

  it("matches runs that are part of the passage", () => {
    expect(inPassage("Calvin cycle in the", passage)).toBe(true);
    expect(inPassage("CALVIN  CYCLE", passage)).toBe(true);
    expect(inPassage("thylakoid", passage)).toBe(false);
  });

  it("ignores very short runs", () => {
    expect(inPassage("the", passage)).toBe(false);
  });

  it("splits text at a char range", () => {
    expect(splitAtRange("abcdef", 2, 4)).toEqual(["ab", "cd", "ef"]);
    expect(splitAtRange("abc", undefined, 2)).toEqual(["abc", "", ""]);
    expect(splitAtRange("abc", 2, 10)).toEqual(["abc", "", ""]);
  });
});

describe("findQuote", () => {
  const text = "Intro.\n\nBees visit flowers. Honey is made\nfrom nectar. Wax comes from glands.";

  it("finds the quote inside the cited passage, ignoring whitespace differences", () => {
    const range = findQuote(text, { char_start: 8, char_end: text.length }, "Honey is made from nectar.");
    expect(range && text.slice(range.start, range.end)).toBe("Honey is made\nfrom nectar.");
  });

  it("handles truncated snippets and misses", () => {
    expect(findQuote(text, {}, "Wax comes from…")).toEqual({ start: text.indexOf("Wax"), end: text.indexOf("Wax") + 14 });
    expect(findQuote(text, {}, "Not in the text at all")).toBeNull();
    expect(findQuote(undefined, {}, "x")).toBeNull();
  });
});

describe("inPassage across line breaks", () => {
  const sentence = normalizeText("Marker007 appears only here.");
  it("matches lines that contain, start or end the sentence", () => {
    expect(inPassage("This is page 7 of the guide. Marker007 appears only here. Photosynthesis", sentence)).toBe(true);
    expect(inPassage("of the guide. Marker007 appears", sentence)).toBe(true);
    expect(inPassage("only here. Photosynthesis converts light", sentence)).toBe(false); // too short an overlap
    expect(inPassage("Photosynthesis converts light energy", sentence)).toBe(false);
  });
});
