import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vite-plus/test";

const mounted: Array<{ root: Root; host: HTMLElement }> = [];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

export function createTestRoot() {
  const host = document.body.appendChild(document.createElement("div"));
  const entry = { host, root: createRoot(host) };
  mounted.push(entry);
  return entry;
}

afterEach(() => {
  // Unmount while effects can still use this test's timers and fetch implementation.
  try {
    for (const { root, host } of mounted.splice(0).reverse()) {
      act(() => root.unmount());
      host.remove();
    }
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
