/** Helpers for highlighting a cited passage inside a rendered source. */

export function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[­​]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Whether a run of rendered text (e.g. one PDF text-layer item) belongs to the passage.
 * Very short runs are skipped: they would match almost anywhere.
 */
export function inPassage(run: string, normalizedPassage: string, minLength = 4): boolean {
  const needle = normalizeText(run);
  if (needle.length < minLength || !normalizedPassage) return false;
  if (normalizedPassage.includes(needle)) return true;
  // A short passage inside a longer line, or a passage that starts or ends partway through it.
  if (normalizedPassage.length >= 12 && needle.includes(normalizedPassage)) return true;
  const max = Math.min(needle.length, normalizedPassage.length);
  for (let k = max; k >= 12; k--) {
    if (needle.endsWith(normalizedPassage.slice(0, k)) || needle.startsWith(normalizedPassage.slice(-k))) return true;
  }
  return false;
}

/**
 * Where a citation's quote (its supporting sentence) sits in the source text, searching inside
 * the cited passage first. Returns null when it can't be found.
 */
export function findQuote(
  text: string | undefined,
  locator: { char_start?: number; char_end?: number },
  quote: string | undefined,
): { start: number; end: number } | null {
  if (!text || !quote) return null;
  const needle = quote.replace(/…$/, "").trim();
  if (needle.length < 8) return null;
  const from = locator.char_start ?? 0;
  const to = locator.char_end ?? text.length;
  const inside = text.slice(from, to).indexOf(needle);
  if (inside !== -1) return { start: from + inside, end: from + inside + needle.length };
  // The snippet collapses whitespace; retry on a whitespace-insensitive pattern.
  const pattern = new RegExp(needle.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
  const match = pattern.exec(text.slice(from, to));
  return match ? { start: from + match.index, end: from + match.index + match[0].length } : null;
}

/** Split text into [before, passage, after] using the passage's char range. */
export function splitAtRange(text: string, start?: number, end?: number): [string, string, string] {
  if (start === undefined || end === undefined || start < 0 || end > text.length || start >= end) {
    return [text, "", ""];
  }
  return [text.slice(0, start), text.slice(start, end), text.slice(end)];
}
