import type { Metadata } from "next";

import { ChatLayout } from "@/components/chat/chat-layout";
import { ChatView } from "@/components/chat/chat-view";

export const metadata: Metadata = { title: "Chat · Elucen" };

export default async function Page({ params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  return (
    <ChatLayout activeId={conversationId}>
      <ChatView key={conversationId} conversationId={conversationId} />
    </ChatLayout>
  );
}
