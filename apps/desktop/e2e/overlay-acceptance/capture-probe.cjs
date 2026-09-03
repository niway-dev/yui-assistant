// Phase 2 acceptance test (docs/execution-plan.md) — the separate-process
// capture. Launched by Playwright as its OWN Electron main process, entirely
// distinct from the app-under-test's OS process: this file never creates a
// BrowserWindow of its own, so nothing it does is itself subject to content
// protection. It exists to answer one question — "what does an
// entire-display `desktopCapturer` capture actually contain right now?" —
// from outside the protected window's process, which is what the spec
// (`09-reimplementation-reference.md` §1) requires this test to prove.
//
// Plain CommonJS, no build step: this is a test fixture, not app source, and
// keeping it dependency-free (only `electron` + Node builtins) means it can
// be launched directly as `electron capture-probe.cjs` with no bundler
// involved, so there is no risk of it silently picking up app code.
//
// Communicates with the Playwright test only via two env vars (never argv —
// `_electron.launch()` / Chromium may prepend debugging flags to argv, which
// makes positional parsing unreliable) and one JSON result file:
//   CAPTURE_PROBE_OUTPUT_PNG  — where to write the captured screen as a PNG
//   CAPTURE_PROBE_RESULT_JSON — where to write a small JSON status report
"use strict";

const { app, desktopCapturer, systemPreferences, screen } = require("electron");
const fs = require("node:fs");

function writeResult(payload) {
  fs.writeFileSync(process.env.CAPTURE_PROBE_RESULT_JSON, JSON.stringify(payload, null, 2));
}

app.whenReady().then(async () => {
  try {
    const outPng = process.env.CAPTURE_PROBE_OUTPUT_PNG;
    if (!outPng || !process.env.CAPTURE_PROBE_RESULT_JSON) {
      throw new Error("CAPTURE_PROBE_OUTPUT_PNG / CAPTURE_PROBE_RESULT_JSON env vars are required");
    }

    // The critical, named precondition (docs/execution-plan.md Phase 2):
    // `desktopCapturer.getSources()` requires the macOS Screen Recording OS
    // permission. Checked here, in the same process that will attempt the
    // capture, rather than assumed — a denied/undetermined status is reported
    // as data, never silently worked around.
    let permissionStatus = "n/a (not darwin)";
    if (process.platform === "darwin") {
      permissionStatus = systemPreferences.getMediaAccessStatus("screen");
      if (permissionStatus !== "granted") {
        writeResult({
          ok: false,
          reason: "screen-recording-permission-not-granted",
          permissionStatus,
        });
        app.exit(0);
        return;
      }
    }

    // CAPTURE_PROBE_CHECK_PERMISSION_ONLY=1: used by the test's upfront gate
    // to answer "is capture even possible here?" without doing a real,
    // heavier capture — see e2e/overlay-acceptance/overlay-acceptance.spec.ts.
    if (process.env.CAPTURE_PROBE_CHECK_PERMISSION_ONLY === "1") {
      writeResult({ ok: true, permissionStatus });
      app.exit(0);
      return;
    }

    const display = screen.getPrimaryDisplay();
    // Request the thumbnail at (approximately) the display's real pixel
    // size — the default 150x150 thumbnail would downscale a small marker
    // region past recognition. `scaleFactor` accounts for Retina/HiDPI.
    const width = Math.round(display.size.width * display.scaleFactor);
    const height = Math.round(display.size.height * display.scaleFactor);

    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width, height },
    });

    if (sources.length === 0) {
      writeResult({ ok: false, reason: "no-screen-sources-returned" });
      app.exit(1);
      return;
    }

    // `desktopCapturer` reports `display_id` as a string while `screen`
    // reports `id` as a number (a documented Electron trap) — compare as
    // strings. Fall back to the first source if no id matches, so a single-
    // display CI runner still works even if the ids disagree for any reason.
    const primary =
      sources.find((source) => source.display_id === String(display.id)) ?? sources[0];

    const png = primary.thumbnail.toPNG();
    fs.writeFileSync(outPng, png);

    const size = primary.thumbnail.getSize();
    writeResult({
      ok: true,
      pngPath: outPng,
      sourceId: primary.id,
      sourceName: primary.name,
      width: size.width,
      height: size.height,
    });
    app.exit(0);
  } catch (error) {
    writeResult({
      ok: false,
      reason: "exception",
      message: error && error.stack ? String(error.stack) : String(error),
    });
    app.exit(1);
  }
});
