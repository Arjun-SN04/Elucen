/**
 * Citation markers in answers: "[1]", "[1, 3]" or "[1][2]". The answer is Markdown, so
 * markers are rewritten into links with a `#cite-N` href that the renderer turns into pills.
 */

const MARKER = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g;
const CODE = /(```[\s\S]*?```|`[^`\n]*`)/g;

export const CITE_PREFIX = "#cite-";

/** Replace citation markers with `[N](#cite-N)` links, leaving code untouched. */
export function linkCitations(markdown: string, known?: ReadonlySet<number>): string {
  return markdown
    .split(CODE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(MARKER, (match, group: string) => {
            const numbers = group.split(",").map((n) => Number.parseInt(n.trim(), 10));
            if (known && !numbers.some((n) => known.has(n))) return match;
            return numbers
              .filter((n) => !known || known.has(n))
              .map((n) => `[${n}](${CITE_PREFIX}${n})`)
              .join("");
          }),
    )
    .join("");
}

export function citationNumber(href: string | undefined): number | null {
  if (!href?.startsWith(CITE_PREFIX)) return null;
  const n = Number.parseInt(href.slice(CITE_PREFIX.length), 10);
  return Number.isFinite(n) ? n : null;
}

/** Markers in order of first appearance. */
export function citedMarkers(text: string): number[] {
  const seen: number[] = [];
  for (const match of text.matchAll(MARKER)) {
    for (const part of match[1]!.split(",")) {
      const n = Number.parseInt(part.trim(), 10);
      if (!seen.includes(n)) seen.push(n);
    }
  }
  return seen;
}

