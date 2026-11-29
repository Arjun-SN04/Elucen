"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/auth-client";
import type { SocialProvider } from "@/lib/server-env";

const LABELS: Record<SocialProvider, string> = { google: "Google", github: "GitHub" };

function ProviderIcon({ provider }: { provider: SocialProvider }) {
  if (provider === "github") {
    return (
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden fill="currentColor">
        <path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.2-3.1-.1-.4-.5-1.6.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.6.2 2.8.1 3.2.8.8 1.2 1.9 1.2 3.1 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12Z" />
    </svg>
  );
}

export function SocialButtons({ providers, callbackURL }: { providers: SocialProvider[]; callbackURL: string }) {
  const [pending, setPending] = useState<SocialProvider | null>(null);
  if (providers.length === 0) return null;

  async function handle(provider: SocialProvider) {
    setPending(provider);
    const { error } = await signIn.social({ provider, callbackURL });
    if (error) {
      setPending(null);
      toast.error(error.message ?? `Couldn't sign in with ${LABELS[provider]}.`);
    }
  }

  return (
    <div className="grid gap-2">
      {providers.map((p) => (
        <Button key={p} type="button" variant="outline" disabled={pending !== null} onClick={() => handle(p)}>
          <ProviderIcon provider={p} />
          Continue with {LABELS[p]}
        </Button>
      ))}
      <div className="text-muted-foreground relative my-2 text-center text-xs">
        <span className="bg-card relative z-10 px-2">or</span>
        <span className="bg-border absolute inset-x-0 top-1/2 h-px" aria-hidden />
      </div>
    </div>
  );
}
