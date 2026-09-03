/**
 * The dev-only escape hatch for the Phase 2 acceptance test's negative case
 * (`docs/execution-plan.md` §Phase 2, step 3 / `09-reimplementation-reference.md`
 * §1's platform boundary test): a control build with `setContentProtection`
 * disabled, so the capture path itself can be proven real rather than merely
 * "failing to see the window" for an unrelated reason.
 *
 * Gated on two independent conditions, both required:
 *
 * 1. `OVERLAY_DISABLE_CONTENT_PROTECTION=1` in the environment — absent by
 *    default, so an ordinary dev run still ships real protection.
 * 2. `!isPackaged` — Electron's own signal (`app.isPackaged`) that this
 *    process is running from source/an unpacked build, never from a real
 *    installer. `electron-builder` always produces a packaged app, and
 *    nothing this repository's config, env files, or build scripts can set
 *    controls that flag — Electron derives it from how the running binary
 *    was launched. So it is not merely discouraged to ship this disabled;
 *    there is no way to make a packaged build read `isPackaged === false`,
 *    which is what would be required for the env var to have any effect.
 *
 * Kept free of any `electron` import (`isPackaged` is passed in rather than
 * read via `app.isPackaged` here) so this gating logic — the part that
 * actually matters to get right — is unit-testable without a live Electron
 * process, mirroring `SettingsStore`'s "take it as an argument" pattern.
 */
export function shouldEnableContentProtection(options: {
  isPackaged: boolean;
  env?: Pick<NodeJS.ProcessEnv, "OVERLAY_DISABLE_CONTENT_PROTECTION">;
}): boolean {
  const env = options.env ?? process.env;
  const devOverrideRequested = env.OVERLAY_DISABLE_CONTENT_PROTECTION === "1";
  return !(devOverrideRequested && !options.isPackaged);
}
