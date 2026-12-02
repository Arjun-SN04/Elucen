"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";

const EMOJI: [string, string][] = [
  ["📄", "page document"], ["📝", "note memo"], ["📚", "books library"], ["📖", "book read"], ["🗓️", "calendar meeting"],
  ["✅", "check done"], ["📌", "pin"], ["💡", "idea"], ["🔬", "research science"], ["🧪", "experiment lab"],
  ["🚀", "launch rocket project"], ["🎯", "goal target"], ["📊", "chart data"], ["📈", "growth"], ["🗂️", "folder files"],
  ["🧠", "brain think"], ["⭐", "star"], ["🔥", "fire hot"], ["💼", "work business"], ["🏛️", "law policy"],
  ["⚖️", "legal scale"], ["🎓", "study school"], ["✏️", "write pencil"], ["🛠️", "tools build"], ["💻", "code laptop"],
  ["🌍", "world web"], ["🎨", "design art"], ["🎬", "video film"], ["🎧", "audio podcast"], ["📷", "photo camera"],
  ["🧾", "invoice receipt"], ["💰", "money finance"], ["🏠", "home"], ["❤️", "heart love"], ["🌱", "growth plant"],
  ["☕", "coffee"], ["🗺️", "map plan"], ["🔑", "key"], ["🧩", "puzzle"], ["📣", "announce"],
];

/** A small emoji grid with search, for page icons. */
export function EmojiPicker({ onPick, onRemove }: { onPick: (emoji: string) => void; onRemove?: () => void }) {
  const [query, setQuery] = useState("");
  const shown = EMOJI.filter(([e, words]) => !query || words.includes(query.toLowerCase()) || e === query);
  return (
    <div className="grid w-72 gap-2">
      <div className="flex gap-2">
        <Input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search or paste an emoji"
          className="h-8"
          onKeyDown={(e) => {
            if (e.key === "Enter" && query.trim()) onPick(shown[0]?.[0] ?? query.trim().slice(0, 8));
          }}
        />
        {onRemove && (
          <button type="button" onClick={onRemove} className="text-muted-foreground hover:text-foreground shrink-0 text-xs">
            Remove
          </button>
        )}
      </div>
      <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto">
        {shown.map(([e]) => (
          <button
            key={e}
            type="button"
            onClick={() => onPick(e)}
            className="hover:bg-muted grid size-8 place-items-center rounded-md text-xl"
            aria-label={`Use ${e}`}
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}
