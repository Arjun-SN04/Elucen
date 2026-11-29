/**
 * Citation markers in answers: "[1]", "[1, 3]" or "[1][2]". The answer is Markdown, so
 * markers are rewritten into links with a `#cite-N` href that the renderer turns into pills.
 */

const MARKER = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()/g;
const CODE = /(```[\s\S]*?```|`[^`\n]*`)/g;

export const CITE_PREFIX = "#cite-";

// Some models (gpt-oss) write 【1】 or 【1†L3-L5】, or use full-width brackets and commas.
const ALT_MARKER = /[\u3010\uff3b]\s*(\d{1,3}(?:\s*[,\uff0c]\s*\d{1,3})*)\s*(?:\u2020[^\u3011\uff3d]*)?[\u3011\uff3d]/g;

/** Rewrite alternative citation markers as [n] (the API does the same before saving). */
export function normalizeMarkers(text: string): string {
  return text.replace(ALT_MARKER, (_, group: string) => `[${group.split(/\s*[,\uff0c]\s*/).join(", ")}]`);
}

// Em/en dashes joining clauses ("two seasons \u2013 the first aired"); number ranges stay.
const CLAUSE_DASH = /(?<=\p{L})\s*[\u2014\u2013]\s*(?=\p{L})|\s+[\u2014\u2013]\s+/gu;

/** Same as the API's tidy_dashes: shows streaming answers the way they are saved. */
export function tidyDashes(text: string): string {
  return text.replace(CLAUSE_DASH, ", ");
}

/** Replace citation markers with `[N](#cite-N)` links, leaving code untouched. */
export function linkCitations(markdown: string, known?: ReadonlySet<number>): string {
  return tidyDashes(normalizeMarkers(markdown))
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

const DISPLAY_MATH = /\\\[([\s\S]+?)\\\]/g;
const INLINE_MATH = /\\\(([\s\S]+?)\\\)/g;

/**
 * Models write LaTeX as \( ... \) and \[ ... \]. remark-math only understands dollars, and
 * single dollars are left off (so "$5 and $10" stays text): inline maths becomes $$...$$ within
 * the line, and display maths goes on its own lines. Code is left untouched.
 */
export function normalizeMath(markdown: string): string {
  return markdown
    .split(CODE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(DISPLAY_MATH, (_, math: string) => `\n$$\n${math.trim()}\n$$\n`)
            .replace(INLINE_MATH, (_, math: string) => `$$${math.trim()}$$`),
    )
    .join("");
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

