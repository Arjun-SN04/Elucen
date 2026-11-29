import type { Metadata } from "next";
import { Suspense } from "react";

import { ChatLayout } from "@/components/chat/chat-layout";
import { NewChat } from "@/components/chat/new-chat";

export const metadata: Metadata = { title: "Chat · Elucen" };

export default function Page() {
  return (
    <ChatLayout>
      <Suspense>
        <NewChat />
      </Suspense>
    </ChatLayout>
  );
}
