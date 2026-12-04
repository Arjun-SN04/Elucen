/** The collaboration server's WebSocket URL. Empty: live editing is off and pages autosave over the API. */
export const COLLAB_URL = process.env.NEXT_PUBLIC_COLLAB_URL ?? "";

const COLORS = ["#2563eb", "#db2777", "#16a34a", "#ea580c", "#7c3aed", "#0891b2", "#ca8a04", "#dc2626"];

/** A stable cursor colour for a user. */
export function colorFor(userId: string): string {
  let hash = 0;
  for (const ch of userId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length]!;
}
