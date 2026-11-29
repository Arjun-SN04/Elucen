/** Where a chunk sits in its source. Mirrors `locator` on chunks and citations in the API. */
export interface Locator {
  page?: number;
  page_end?: number;
  heading_path?: string[];
  start_ms?: number;
  end_ms?: number;
  char_start?: number;
  char_end?: number;
}

export function asLocator(value: unknown): Locator {
  if (typeof value !== "object" || value === null) return {};
  const v = value as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
  return {
    page: num(v.page),
    page_end: num(v.page_end),
    heading_path: Array.isArray(v.heading_path) ? v.heading_path.filter((h): h is string => typeof h === "string") : undefined,
    start_ms: num(v.start_ms),
    end_ms: num(v.end_ms),
    char_start: num(v.char_start),
    char_end: num(v.char_end),
  };
}

/** Heading text without Markdown emphasis marks ("*Black Clover*" -> "Black Clover"). */
export function plainHeading(text: string): string {
  return text.replace(/(\*{1,3}|_{1,3})(\S(?:.*?\S)?)\1/g, "$2").trim();
}

/** "1:05" or "1:02:05". */
export function formatTimestamp(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

/** Short human-readable location: "p. 3", "pp. 3–4", "2:05" or a heading path. */
export function locationLabel(locator: Locator): string {
  if (locator.page !== undefined) {
    return locator.page_end && locator.page_end !== locator.page
      ? `pp. ${locator.page}–${locator.page_end}`
      : `p. ${locator.page}`;
  }
  if (locator.start_ms !== undefined) return formatTimestamp(locator.start_ms);
  if (locator.heading_path?.length) return locator.heading_path.map(plainHeading).join(" › ");
  return "";
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
