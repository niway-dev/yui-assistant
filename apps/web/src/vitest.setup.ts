import "@testing-library/jest-dom/vitest";

// jsdom does not implement matchMedia; the reduced-motion CSS lives entirely
// in stylesheets, but IntersectionObserver-based scroll animations check it
// defensively at runtime (see components/landing/use-reveal.ts).
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom does not implement IntersectionObserver at all; the scroll-reveal
// hook falls back to "visible immediately" when it's undefined, so stub it
// out rather than special-casing tests in the component.
if (!("IntersectionObserver" in window)) {
  class MockIntersectionObserver implements IntersectionObserver {
    readonly root: Element | Document | null = null;
    readonly rootMargin: string = "";
    readonly thresholds: ReadonlyArray<number> = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  // @ts-expect-error -- jsdom has no real IntersectionObserver to match against
  window.IntersectionObserver = MockIntersectionObserver;
}
