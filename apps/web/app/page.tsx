import type { Metadata } from "next";

import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "Elucen · Ask your documents. See the proof.",
  description:
    "Turn your PDFs, documents, web pages and videos into a workspace you can question. Every answer cites the exact page, passage or moment it came from.",
};

export default function HomePage() {
  return <LandingPage />;
}
