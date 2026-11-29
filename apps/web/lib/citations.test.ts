import { describe, expect, it } from "vitest";

import { citationNumber, citedMarkers, linkCitations, normalizeMath, tidyDashes } from "./citations";
import { asLocator, formatBytes, formatTimestamp, locationLabel } from "./locator";

describe("normalizeMath", () => {
  it("turns LaTeX delimiters into remark-math dollars, outside code only", () => {
    expect(normalizeMath("Solve \\(3x + 7 = 22\\) now")).toBe("Solve $$3x + 7 = 22$$ now");
    expect(normalizeMath("Then \\[ x = 5 \\] done")).toBe("Then \n$$\nx = 5\n$$\n done");
    expect(normalizeMath("`\\(raw\\)` and \\(y\\)")).toBe("`\\(raw\\)` and $$y$$");
    expect(normalizeMath("It costs $5 and $10.")).toBe("It costs $5 and $10.");
  });
});

describe("linkCitations", () => {
  it("turns markers into citation links", () => {
    expect(linkCitations("Plants make sugar [1]. Also [2, 3].")).toBe(
      "Plants make sugar [1](#cite-1). Also [2](#cite-2)[3](#cite-3).",
    );
  });

  it("leaves code and existing links alone", () => {
    const md = "Use `arr[1]` and\n```\nx = y[2]\n```\nsee [docs](https://example.com) [1]";
    expect(linkCitations(md)).toBe(
      "Use `arr[1]` and\n```\nx = y[2]\n```\nsee [docs](https://example.com) [1](#cite-1)",
    );
  });

  it("accepts the markers some models use", () => {
    expect(linkCitations("Page 7 \u30101\u3011 and \u30102\u2020L3-L5\u3011 and \uff3b3\uff3d")).toBe(
      "Page 7 [1](#cite-1) and [2](#cite-2) and [3](#cite-3)",
    );
  });

  it("drops markers that don't match a citation", () => {
    expect(linkCitations("A [1] B [9] C [1, 9]", new Set([1]))).toBe(
      "A [1](#cite-1) B [9] C [1](#cite-1)",
    );
  });
});

describe("tidyDashes", () => {
  it("turns clause dashes into commas and keeps ranges", () => {
    expect(tidyDashes("two seasons \u2013 the first aired 2017\u20132021")).toBe("two seasons, the first aired 2017\u20132021");
    expect(tidyDashes("popular\u2014very popular")).toBe("popular, very popular");
  });
});

describe("citation helpers", () => {
  it("reads citation numbers from hrefs", () => {
    expect(citationNumber("#cite-12")).toBe(12);
    expect(citationNumber("https://example.com")).toBeNull();
    expect(citationNumber(undefined)).toBeNull();
  });

  it("lists markers in order of appearance", () => {
    expect(citedMarkers("x [2] y [1, 2] z [3][1]")).toEqual([2, 1, 3]);
  });
});

describe("locator", () => {
  it("labels pages, ranges, timestamps and headings", () => {
    expect(locationLabel({ page: 4 })).toBe("p. 4");
    expect(locationLabel({ page: 4, page_end: 6 })).toBe("pp. 4–6");
    expect(locationLabel({ start_ms: 125_000 })).toBe("2:05");
    expect(locationLabel({ heading_path: ["Guide", "Setup"] })).toBe("Guide › Setup");
    expect(locationLabel({ heading_path: ["*Black Clover*", "Media"] })).toBe("Black Clover › Media");
    expect(locationLabel({})).toBe("");
  });

  it("formats timestamps and sizes", () => {
    expect(formatTimestamp(3_725_000)).toBe("1:02:05");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(52_428_800)).toBe("50 MB");
  });

  it("parses untrusted locator objects", () => {
    expect(asLocator({ page: 2, heading_path: ["A", 3], char_start: "x" })).toEqual({
      page: 2,
      page_end: undefined,
      heading_path: ["A"],
      start_ms: undefined,
      end_ms: undefined,
      char_start: undefined,
      char_end: undefined,
    });
    expect(asLocator(null)).toEqual({});
  });
});
