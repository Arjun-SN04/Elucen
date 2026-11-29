"use client";

import {
  Content as AccordionContent,
  Header as AccordionHeader,
  Item as AccordionItem,
  Root as Accordion,
  Trigger as AccordionTrigger,
} from "@animate-ui/react/primitives/radix-ui/accordion";
import { Plus } from "lucide-react";

/** Animate UI accordion: one answer open at a time, opening and closing smoothly. */
export function FaqAccordion({ items }: { items: { q: string; a: string }[] }) {
  return (
    <Accordion type="single" collapsible className="divide-y border-y">
      {items.map(({ q, a }) => (
        <AccordionItem key={q} value={q} className="group">
          <AccordionHeader>
            <AccordionTrigger className="flex w-full cursor-pointer items-center justify-between gap-6 py-5 text-left text-[17px] font-medium">
              {q}
              <Plus
                className="text-muted-foreground size-5 shrink-0 transition-transform duration-300 ease-out group-data-[state=open]:rotate-45"
                strokeWidth={1.75}
                aria-hidden
              />
            </AccordionTrigger>
          </AccordionHeader>
          <AccordionContent transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
            <p className="text-muted-foreground pb-5 leading-relaxed">{a}</p>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
