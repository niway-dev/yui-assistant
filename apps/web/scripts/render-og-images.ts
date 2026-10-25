/**
 * Renders the social preview cards (`public/og/home-<locale>.png`, 1200×630) that `landingHead`
 * points `og:image` / `twitter:image` at. The copy comes from the i18n catalog (`ogCardCopy`), so
 * after changing it run `bun run og:render` from `apps/web` and commit the PNGs together with
 * `og-cards.rendered.json`, the copy they were rendered from. A test fails while the two differ.
 *
 * Each card is an HTML page using the site's own fonts and palette, screenshotted by headless
 * Chrome. Set CHROME_PATH when Chrome is not at the macOS default location.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locale } from "@invisible-assistant/i18n";
import { ogCardCopy } from "../src/lib/seo";

const CHROME =
  process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WEB_ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = join(WEB_ROOT, "public", "og");
const MANIFEST = join(WEB_ROOT, "scripts", "og-cards.rendered.json");
const LOCALES = ["en", "es"] as const satisfies readonly Locale[];

if (!existsSync(CHROME)) {
  throw new Error(`Chrome not found at ${CHROME}. Set CHROME_PATH to a Chrome or Chromium binary.`);
}

// Chrome falls back to another font without a word when a file is missing, so resolve each one
// the way Node does (wherever bun linked the package) and stop if it is not there.
const require = createRequire(import.meta.url);
function fontUrl(pkg: string, file: string) {
  const path = join(dirname(require.resolve(`${pkg}/package.json`)), "files", file);
  if (!existsSync(path)) throw new Error(`Font file missing: ${path}`);
  return `url("file://${path}")`;
}

// The mascot's body outline, from `BLOB` in src/components/landing/yui-mascot.tsx.
const BLOB =
  "M24.7167 59.574C42.2286 42.8356 66.8006 35.2215 90.9628 36.0642C115.124 36.9071 138.932 46.2076 154.917 63.3699C170.917 80.5489 179.034 105.56 171.877 137.707L171.872 137.733L171.863 137.759C165.194 157.487 149.652 170.609 130.571 178.095L130.534 178.11L130.494 178.119C104.489 183.739 71.8272 183.441 45.8192 179.793L45.7772 179.787L45.7372 179.774C21.6298 172.103 3.24849 158.034 0.892438 137.655C-3.21015 102.165 7.19116 76.3255 24.7167 59.574Z";

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function cardHtml(locale: Locale): string {
  const copy = ogCardCopy(locale);

  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><style>
@font-face { font-family: Geist; font-weight: 100 900; src: ${fontUrl("@fontsource-variable/geist", "geist-latin-wght-normal.woff2")}; }
@font-face { font-family: "Geist Mono"; font-weight: 100 900; src: ${fontUrl("@fontsource-variable/geist-mono", "geist-mono-latin-wght-normal.woff2")}; }
@font-face { font-family: "Instrument Serif"; font-style: italic; src: ${fontUrl("@fontsource/instrument-serif", "instrument-serif-latin-400-italic.woff2")}; }
* { box-sizing: border-box; margin: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
body {
  position: relative; display: flex; align-items: center; gap: 56px; padding: 0 88px;
  background:
    radial-gradient(620px 420px at 86% 40%, rgba(108, 43, 255, 0.42), transparent 70%),
    radial-gradient(520px 360px at 6% 104%, rgba(0, 229, 255, 0.10), transparent 70%),
    #0d0b10;
  color: #f2f2f4; font-family: Geist, sans-serif;
}
.copy { flex: 1; }
.eyebrow { font-family: "Geist Mono", monospace; font-size: 22px; letter-spacing: 0.06em; text-transform: uppercase; color: rgba(255, 255, 255, 0.62); }
h1 { margin-top: 26px; font-size: 84px; font-weight: 600; line-height: 1.02; letter-spacing: -0.035em; }
h1 em { display: block; margin-top: 8px; font-family: "Instrument Serif", serif; font-weight: 400; letter-spacing: -0.02em; color: #b99cff; }
.note { margin-top: 34px; font-family: "Geist Mono", monospace; font-size: 22px; color: rgba(255, 255, 255, 0.72); }
.brand { position: absolute; left: 88px; top: 56px; font-size: 26px; font-weight: 600; letter-spacing: -0.01em; }
.brand span { color: #b99cff; }
.domain { position: absolute; right: 88px; top: 60px; font-family: "Geist Mono", monospace; font-size: 22px; color: rgba(255, 255, 255, 0.58); }
svg { flex: none; filter: drop-shadow(0 12px 40px rgba(108, 43, 255, 0.55)); }
</style></head><body>
<div class="brand">Ask <span>Yui</span></div>
<div class="domain">askyui.app</div>
<div class="copy">
  <p class="eyebrow">${escape(copy.eyebrow)}</p>
  <h1>${escape(copy.headlineLead)}<em>${escape(copy.headlineAccent)}</em></h1>
  <p class="note">${escape(copy.note)}</p>
</div>
<svg viewBox="-10 -10 208 203" width="300" height="293" aria-hidden="true">
  <path d="${BLOB}" fill="#1a1a1f" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>
  <ellipse cx="56.9" cy="116.6" rx="13.5" ry="22" fill="#f2f2f4"/>
  <ellipse cx="116.9" cy="116.6" rx="13.5" ry="22" fill="#f2f2f4"/>
  <g stroke="#00ff85" stroke-width="10" stroke-linecap="round" fill="none">
    <path d="M139 27.5L149.5 6"/><path d="M160 48.5L181.5 37.5"/>
  </g>
</svg>
</body></html>`;
}

const scratch = mkdtempSync(join(tmpdir(), "yui-og-"));
mkdirSync(OUT_DIR, { recursive: true });

for (const locale of LOCALES) {
  const page = join(scratch, `${locale}.html`);
  const out = join(OUT_DIR, `home-${locale}.png`);
  writeFileSync(page, cardHtml(locale));
  const chrome = spawnSync(CHROME, [
    "--headless",
    "--disable-gpu",
    "--hide-scrollbars",
    "--allow-file-access-from-files",
    "--force-device-scale-factor=1",
    "--window-size=1200,630",
    "--virtual-time-budget=2000",
    `--screenshot=${out}`,
    `file://${page}`,
  ]);
  if (chrome.status !== 0) throw new Error(`Chrome failed for ${locale}: ${chrome.stderr}`);
  console.log(`wrote ${out}`);
}

const rendered = Object.fromEntries(LOCALES.map((locale) => [locale, ogCardCopy(locale)]));
writeFileSync(MANIFEST, `${JSON.stringify(rendered, null, 2)}\n`);
console.log(`wrote ${MANIFEST}`);
