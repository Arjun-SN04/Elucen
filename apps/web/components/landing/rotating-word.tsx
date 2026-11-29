"use client";

import { RotatingText, RotatingTextContainer } from "@animate-ui/react/primitives/texts/rotating";

/** A word that cycles through the kinds of sources (Animate UI rotating text). */
export function RotatingWord({ words, className }: { words: string[]; className?: string }) {
  return (
    <RotatingTextContainer text={words} duration={2600} y={-40} align="start" className={className}>
      <RotatingText className="brand-text" />
    </RotatingTextContainer>
  );
}
