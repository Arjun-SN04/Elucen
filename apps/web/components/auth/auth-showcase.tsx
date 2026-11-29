"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { usePathname } from "next/navigation";

const SCENES = {
  signIn: {
    src: "/photos/auth-signin.webp",
    alt: "An open book on a table in soft morning light",
    title: "Welcome back to your sources.",
  },
  signUp: {
    src: "/photos/auth-signup.webp",
    alt: "Misty hills at dawn",
    title: "Ask questions. Get answers you can check.",
  },
} as const;

/** The photo panel beside the auth forms. Cross-fades when you switch between sign-in and sign-up. */
export function AuthShowcase() {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const key = pathname.startsWith("/sign-up") ? "signUp" : "signIn";
  const scene = SCENES[key];

  return (
    <aside className="relative hidden overflow-hidden bg-zinc-950 text-zinc-50 lg:block" aria-label="About Elucen">
      <AnimatePresence initial={false}>
        <motion.div
          key={key}
          className="absolute inset-0"
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 1.06 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        >
          <Image src={scene.src} alt={scene.alt} fill priority sizes="55vw" className="object-cover" />
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/85 via-zinc-950/10 to-transparent" aria-hidden />
      <div className="relative z-10 flex h-full flex-col justify-end p-12 xl:p-16">
        <AnimatePresence mode="wait" initial={false}>
          <motion.h2
            key={key}
            className="max-w-md text-4xl leading-tight font-semibold tracking-tight text-balance"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.45, ease: "easeOut" }}
          >
            {scene.title}
          </motion.h2>
        </AnimatePresence>
      </div>
    </aside>
  );
}
