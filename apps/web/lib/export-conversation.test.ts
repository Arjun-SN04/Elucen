import { describe, expect, it } from "vitest";

import { conversationMarkdown, safeFilename } from "@/lib/export-conversation";
import { pendingStatusText } from "@/hooks/use-chat";

const pdf = {
  marker: 1,
  source_title: "Report.pdf",
  source_type: "pdf",
  locator: { page: 3 },
  quote: "q",
  chunk_id: "c",
  source_id: "s",
};
const web = { ...pdf, marker: 2, source_title: "Wiki", source_type: "web", locator: {}, url: "https://example.com/a", chunk_id: null, source_id: null };

describe("conversationMarkdown", () => {
  it("writes questions as headings and lists each answer's sources", () => {
    const md = conversationMarkdown("Growth", [
      { role: "user", content: "Who grew?", citations: [], created_at: "" },
      { role: "assistant", content: "Mid-sized teams [1][2].", citations: [pdf, web], created_at: "" },
    ]);
    expect(md).toContain("# Growth");
    expect(md).toContain("## Who grew?");
    expect(md).toContain("1. Report.pdf (p. 3)");
    expect(md).toContain("2. Wiki (https://example.com/a)");
  });

  it("makes safe file names", () => {
    expect(safeFilename("Q3: growth / risks?")).toBe("Q3-growth-risks.md");
    expect(safeFilename("???")).toBe("conversation.md");
  });
});

describe("pendingStatusText", () => {
  it("describes each stage", () => {
    expect(pendingStatusText({ stage: "searching", webSearch: false })).toBe("Searching your sources…");
    expect(pendingStatusText({ stage: "searching", webSearch: true })).toBe("Searching your sources and the web…");
    expect(pendingStatusText({ stage: "web", webSearch: true, passages: 4 })).toBe("4 passages found. Reading the web…");
    expect(pendingStatusText({ stage: "writing", webSearch: true, passages: 1, webPages: 3 })).toBe(
      "1 passage and 3 web pages found. Writing the answer…",
    );
  });
});
