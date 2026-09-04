// Phase 2 acceptance test (docs/execution-plan.md) — a plain, ordinary
// Electron window standing in for "the meeting app" / "whatever else has OS
// focus". The spec explicitly does not require a real meeting app (Zoom,
// Meet, Teams) for this test, only "a full-screen *something*" — this is
// that something. Launched as its own separate Electron process, never the
// app under test.
//
// Env vars:
//   STAND_IN_BACKGROUND  — CSS colour to fill the window with (default a
//                           plain dark grey, visually distinct from the
//                           overlay's own acceptance-marker colour)
//   STAND_IN_FULLSCREEN  — "1" to enter OS full-screen after showing
"use strict";

const { app, BrowserWindow, screen } = require("electron");

let win;

app.whenReady().then(() => {
  const display = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    width: display.workAreaSize.width,
    height: display.workAreaSize.height,
    show: false,
    webPreferences: { sandbox: true },
  });

  const background = process.env.STAND_IN_BACKGROUND || "#202020";
  void win.loadURL(
    `data:text/html,<body style="margin:0;width:100vw;height:100vh;background:${encodeURIComponent(background)}"></body>`,
  );

  win.once("ready-to-show", () => {
    // Deliberately show() + focus() + app.focus({steal:true}), not
    // showInactive(): this stand-in is meant to hold real OS focus, exactly
    // like the meeting app it represents — the acceptance test's focus
    // assertions (step 4) depend on that being true both before and after it
    // exercises the overlay. `app.focus({steal:true})` is the strongest
    // activation request Electron exposes; if this still doesn't produce
    // `isFocused() === true`, `helpers.ts`'s `checkWindowActivationAvailable()`
    // preflight is designed to catch exactly that and say so plainly rather
    // than let a focus-preservation assertion pass for the wrong reason.
    win.show();
    win.focus();
    app.focus({ steal: true });
    if (process.env.STAND_IN_FULLSCREEN === "1") {
      win.setFullScreen(true);
    }
  });
});

app.on("window-all-closed", () => app.quit());

// No custom IPC surface needed: the Playwright test reads this window's live
// state directly via `electronApp.evaluate(({ BrowserWindow }) => ...)`,
// which runs inside this very process and can call `BrowserWindow.getAllWindows()`
// itself — see e2e/overlay-acceptance/helpers.ts.
