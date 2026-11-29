"use client";

import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import Image from "next/image";
import { useRef } from "react";

/** A photo that fills its (relative) parent, drifts slowly and moves with a gentle scroll parallax. */
export function PhotoBackdrop({
  src,
  priority = false,
  position = "center",
  overlay = "bg-white/10 dark:bg-black/45",
}: {
  src: string;
  priority?: boolean;
  position?: string;
  overlay?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], ["-6%", "6%"]);

  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden" aria-hidden>
      <motion.div className="absolute -inset-y-[8%] inset-x-0" style={reduce ? undefined : { y }}>
        <motion.div
          className="absolute inset-0"
          initial={{ scale: 1.12 }}
          animate={reduce ? { scale: 1.04 } : { scale: [1.12, 1.04], x: ["-1.5%", "1.5%"] }}
          transition={reduce ? { duration: 0 } : { duration: 24, ease: "easeInOut", repeat: Infinity, repeatType: "mirror" }}
        >
          <Image src={src} alt="" fill priority={priority} sizes="(min-width: 1152px) 1152px, 100vw" className="object-cover" style={{ objectPosition: position }} />
        </motion.div>
      </motion.div>
      <div className={`absolute inset-0 ${overlay}`} />
    </div>
  );
}
