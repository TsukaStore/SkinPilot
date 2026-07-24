import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vite-plus/test";

afterEach(cleanup);

// jsdom's Blob intentionally omits the modern stream() method. The app targets
// current browsers where it exists, so tests use Node's standards-compliant Blob.
Object.defineProperty(globalThis, "Blob", {
  configurable: true,
  value: NodeBlob,
});
Object.defineProperty(window, "Blob", { configurable: true, value: NodeBlob });

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(window, "ResizeObserver", {
  writable: true,
  value: ResizeObserverMock,
});

Object.defineProperties(HTMLElement.prototype, {
  setPointerCapture: { configurable: true, value: () => undefined },
  releasePointerCapture: { configurable: true, value: () => undefined },
  hasPointerCapture: { configurable: true, value: () => false },
  scrollTo: { configurable: true, value: () => undefined },
});
