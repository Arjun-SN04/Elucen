import "@testing-library/jest-dom/vitest";

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// Radix primitives rely on these browser APIs, which jsdom doesn't implement.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
window.matchMedia ??= ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

// jsdom has no Web Animations API, which Motion (Animate UI) uses. Animations finish instantly.
if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = function animate() {
    const animation = {
      finished: Promise.resolve(),
      ready: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      currentTime: 0,
      playState: "finished",
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      reverse() {},
      commitStyles() {},
      persist() {},
      addEventListener() {},
      removeEventListener() {},
      updatePlaybackRate() {},
    };
    return animation as unknown as Animation;
  };
}
Element.prototype.getAnimations ??= () => [];
document.getAnimations ??= () => [];
