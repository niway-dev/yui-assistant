import "@testing-library/jest-dom/vitest";
import { beforeEach } from "vitest";
import { resetParakeetAutoDownload } from "@renderer/features/onboarding/parakeet-auto-download-session";

// The automatic Parakeet download is once per app session; each test is a new one.
beforeEach(() => resetParakeetAutoDownload());

// jsdom does not implement matchMedia, which the theme effect subscribes to.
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
