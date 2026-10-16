# Capture invisibility: current guarantees and manual review

**Date:** 2026-10-16

**Status:** Open — code inspection completed; capture behavior requires manual verification.

**Owner:** Product owner will review and verify the coverage.

## Summary

The product requirement is that the entire application remain absent from screen sharing and recording, including windows, modals, inputs, select menus, popovers, and notifications.

The current implementation requests content protection for the main window, widget, panel, and rail popover. It supports changing that protection while the application is running. This does **not** establish that every capture application respects the request, or that every native auxiliary surface is covered.

The most important known limitation is on macOS: Electron documents that applications using ScreenCaptureKit can capture a window despite `setContentProtection(true)`. Rewriting the app in Swift while using the equivalent `NSWindow.sharingType = .none` would retain this limitation.

No live call, receiving-device observation, or recording test was performed during this review. No implementation or architecture change was made.

## Confirmed implementation

- The Settings checkbox, “Show overlay in screen captures,” calls `setCaptureVisible` at runtime: `apps/desktop/src/renderer/src/features/settings/settings-page.tsx`.
- The IPC handler applies the change to the registered protected windows and broadcasts the resulting application state: `apps/desktop/src/main/ipc/overlay.ipc.ts`.
- The registered surfaces are the main window, widget, panel, and rail popover: `apps/desktop/src/main/index.ts`.
- The widget calls `window.setContentProtection(...)` on its existing window; it does not require recreation or an application restart: `apps/desktop/src/main/overlay/overlay-window.ts`.
- The visibility override is intentionally in-memory, starts disabled, and has exposure indicators. See [ADR-0008](../adr/0008-debug-capture-visibility-toggle.md).

The UI's protection state reflects the application's requested configuration. It is not an observation of the remote participant's received video and must not be interpreted as proof that capture exclusion succeeded.

## Coverage and unresolved surfaces

| Surface                                                              | Current evidence                                             | Remaining question                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| Main window, widget, panel                                           | Explicit content-protection calls                            | Does each supported capture path honor them?                     |
| Rail popover                                                         | Explicit protection managed by its controller                | Does exclusion hold when opened, recreated, and toggled?         |
| Inputs, text, modals, and notices rendered inside a protected window | Part of that window's rendered content                       | Verify actual examples under each tested capture path.           |
| Native select dropdowns                                              | `src/renderer/src/ui/select.tsx` renders a native `<select>` | Does the expanded picker create a separately capturable surface? |
| Tray/menu-bar menu                                                   | `src/main/tray.ts` uses `Menu.buildFromTemplate(...)`        | Is the menu or app identity exposed during screen sharing?       |
| OS notifications and native dialogs                                  | Not automatically covered by protection on an app window     | Inventory actual reachable surfaces and test them individually.  |

Paths in the table are relative to `apps/desktop/`. The inspection found no explicit `new Notification` creation in the main-process source search. That is limited evidence, not certification that no OS surface can appear.

Native select or tray-menu leakage has **not** been demonstrated in this review. These are coverage gaps to investigate, not confirmed reproduction cases.

## Platform limitation

Electron's [BrowserWindow documentation](https://www.electronjs.org/docs/latest/api/browser-window#winsetcontentprotectionenable-macos-windows) states that macOS content protection sets `NSWindow`'s sharing type to `NSWindowSharingNone`, but newer applications using ScreenCaptureKit can still capture the window because of an intentional macOS change.

ADR-0008 records an earlier successful Google Meet test. That evidence applies to the tested configuration; it does not certify all macOS versions, browsers, meeting clients, or screen-sharing modes. Windows and Linux behavior must also be established separately if they are included in the product promise; macOS evidence cannot be generalized to them.

## Runtime override risks

- Enabling the demo override deliberately removes content protection from the registered windows.
- The visible warning and reset on application restart reduce accidental reuse, but do not prevent exposure while the override is enabled.
- Disabling the override reapplies protection; it does not prove that the capture client immediately excludes the windows.
- Transition behavior, including any visible frames during launch or toggling, remains unverified.

## Swift assessment

Swift could provide more direct control over native window lifecycle and auxiliary surfaces. It would not, by itself, strengthen the OS guarantee: using `NSWindow.sharingType = .none` encounters the same ScreenCaptureKit limitation as Electron's corresponding call.

There is no demonstrated alternative native technique or comparative benchmark in this review. A migration decision should therefore not assume an invisibility improvement. First demonstrate any proposed native approach under the same capture conditions as the existing app. This note does not propose or approve a migration and creates no new ADR.

## Manual verification checklist

- [ ] Record OS version, app build, meeting client/browser version, and capture mode for each test.
- [ ] Observe the receiving device or its recording, not only the local preview.
- [ ] Test whole-screen sharing and individual-window sharing separately.
- [ ] Cover the supported Meet, Zoom, and Teams configurations; record other supported recording tools separately.
- [ ] Exercise main window, widget, panel, and rail popover.
- [ ] Open every modal, select dropdown, context menu, tooltip, and in-app notification reachable in the tested flow.
- [ ] Inspect tray/menu-bar interactions and any reachable native dialogs, permission prompts, file pickers, and OS notifications.
- [ ] Test launch while sharing, session start/stop, window reopening, and popover recreation.
- [ ] Test protected → visible → protected transitions and inspect the recording for transient exposure.
- [ ] Restart after enabling the demo override and verify the protected default in the actual received capture.
- [ ] Record failures with the exact surface and reproduction steps; distinguish observed leaks from untested coverage.
- [ ] Reconcile UI wording and product claims with verified compatibility and known limitations.

Suggested result fields: date, build/commit, OS, client/browser, capture mode, surface/action, expected result, observed result, evidence location, and follow-up.

## Completion criterion

Document the tested compatibility matrix and resolve or explicitly bound each uncovered surface before treating “the entire app is invisible” as an established product guarantee. Successful tests establish evidence for those configurations, not universal exclusion from all capture mechanisms.
