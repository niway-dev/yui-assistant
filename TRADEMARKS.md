# Trademarks and branding

The code in this repository is licensed under [AGPL-3.0-only](LICENSE). That license covers the
software. **It does not license any name or brand.**

These are not licensed to you:

- the name **Yui**;
- the Yui logo, mascot and other artwork and brand assets;
- the **askyui.app** domain and its subdomains (including the update and download hosts).

## If you fork or redistribute

A fork or modified build must follow the AGPL-3.0 terms, and must not present itself as Yui or
as an official build. At a minimum, change:

- the product name and every place the logo or mascot appears;
- the app id `com.invisibleassistant.desktop` (macOS keys permissions and the app's data
  directory on it), set in `apps/desktop/electron-builder.yml` and `APP_ID` in
  `apps/desktop/src/main/index.ts`;
- the `yui://` deep-link protocol used for browser sign-in;
- the update feed (`publish.url` in `apps/desktop/electron-builder.yml`), so your build never
  reads or writes Yui's feed;
- any API or website URL your build talks to.

Do not use signed builds, license keys or accounts from the official service with a fork.

Nominative references ("compatible with Yui", "forked from Yui") that do not suggest endorsement
are fine.
