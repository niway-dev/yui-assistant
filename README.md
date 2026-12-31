# Yui

**A desktop memory assistant for live conversations: it listens and watches quietly, keeps
context, and answers only when you ask.**

<!-- TODO(owner): add a short demo GIF here (no screenshots or recordings are committed yet). -->

> **Open source under the GNU AGPL v3.0 only.** Yui is licensed under
> [AGPL-3.0-only](LICENSE): you can use, study, change and share it, including for commercial
> work, provided you follow the license. See [License](#license).

## What it does

Yui is a desktop overlay for macOS. During a meeting or interview it:

- transcribes the conversation **on your machine** (Parakeet through sherpa-onnx);
- keeps an append-only session thread, with your profile and notes as context;
- answers questions you ask about the conversation, from a panel that stays out of the way;
- can recap a session afterwards.

Where answers are produced is your choice, per session:

- **This Mac**: a local model (Qwen3.5 through llama.cpp), no network needed for answers;
- **Your own key**: Gemini, OpenAI or Anthropic, using an API key you provide;
- **Yui Cloud**: Yui's hosted model. Not available yet ("Coming soon" in the app).

## Platform support

- **macOS on Apple Silicon (arm64)** is the only supported platform. The bundled engines are
  arm64 builds.
- **Windows and Linux are not supported.** Packaging targets are declared in
  `apps/desktop/electron-builder.yml`, but no workflow builds or signs them and they are untested.
- Intel Macs are not supported.

## Get it

Signed and notarized macOS builds are produced by
[`release-desktop.yml`](.github/workflows/release-desktop.yml) when a desktop release is
tagged. The workflow attaches the DMG to the GitHub Release and publishes the installer and the
auto-update feed to `updates.askyui.app`. The download is also linked from <https://askyui.app>.
Whether a given release exists yet is not something this README can promise: check the
[Releases page](https://github.com/csdev19/invisible-assistant/releases) or the website.

## Run it from source

Requires macOS on Apple Silicon, [Bun](https://bun.sh), Homebrew and roughly 4 GB of free disk for
the local engines and models. The authoritative steps are in
[`apps/desktop/README.md`](apps/desktop/README.md); in short:

```bash
xcode-select --install            # only if command-line tools are missing
brew install cmake                # only if CMake is missing
bun install --frozen-lockfile
bun run --cwd apps/desktop setup:electron   # the Electron binary
bun run setup:local               # builds llama.cpp, installs verified Qwen weights
bash apps/desktop/scripts/setup-local-sherpa.sh   # Parakeet transcription engine (~700 MB)
bun run doctor:local --smoke      # checks hashes; runs a real transcription and local answer
bun run dev:desktop
```

Then grant **Microphone** and **Screen Recording** to the terminal or IDE that launches the app
(in development, macOS attributes the permissions to it), and pick an answer source in
Settings. To use your own key instead of a local model, choose "Own key" and paste a key there.

Not verified here: this quickstart was assembled from the desktop README and `package.json`
scripts, and was not re-run end to end while writing it.

## Privacy

What is checked against the project's own docs and ADRs:

- **Stays on your machine by default:** transcription, the session thread, settings, profiles,
  local answers, screenshots, optional call audio recordings (opt-in, stored locally) and
  `history.md`.
- **Leaves your machine only when you choose it:** with "Own key", the text (and, for actions that
  use it, a screenshot) of your request is sent to the vendor you selected, under your own account
  and key. Those vendors' terms apply. Optional Cloud Sync is off by default; when you turn it on,
  it copies profiles, notes, scripts, meetings and finalized calls (metadata, transcript events,
  summary, checklist and recaps) to your Yui account on Convex. Call audio, screenshots,
  `history.md`, API keys and active calls are never synced, and confidential profiles or calls
  recorded while confidential stay local.
- **Account:** signing in to the Yui website account uses the Yui API.
- **Telemetry** is opt-in and off by default (ADR-0013); it is only active when a build includes
  a project key and you turn it on.

Not verified here: this summary is derived from documentation, not from a network audit of the
running app. The authoritative statements are the [privacy policy](apps/web/src/components/legal/privacy-policy.tsx)
and the ADRs.

## Repository layout

A Bun and Turborepo monorepo. The desktop app is the product; the rest supports it.

| Path                 | What it is                                                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop`       | The Yui overlay (Electron, React). The active product.                                                                                    |
| `apps/web`           | askyui.app: landing site and signed-in account dashboard (TanStack Start).                                                                |
| `apps/api`           | The API behind the account and website (Hono + oRPC, Cloudflare Workers).                                                                 |
| `apps/documentation` | Docs site (Astro Starlight): the desktop app flow and feature docs.                                                                       |
| `apps/video`         | Remotion project that renders Yui's product videos from the desktop components. Renders are never committed.                              |
| `packages/`          | Shared packages (domain, overlay-core, i18n, tokens, web-ui, infra-\*).                                                                   |
| `docs/`              | Living feature docs (`docs/features/`), architecture invariants (`docs/architecture.md`), specs, plans, audits and the provenance ledger. |

Common commands: `bun run dev`, `bun run build`, `bun run check-types`, `bun run test`,
`bun run verify`. Architecture and conventions are in [`CLAUDE.md`](CLAUDE.md). The
[`apps/desktop` README](apps/desktop/README.md) has the full desktop setup, testing and signing notes.

## Contributing and security

Pull requests from outside contributors are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md)
and sign the [Contributor License Agreement](CLA.md) before your first pull request. Issues
start in the [issue tracker](https://github.com/csdev19/invisible-assistant/issues); report
vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

Yui — Copyright (C) 2026 Cristian Sotomayor, published by Niway S.A.C.

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU Affero General Public License as published by the Free Software Foundation, **version 3
only** (`AGPL-3.0-only`) — not any later version. It is distributed WITHOUT ANY WARRANTY. The
full text is in [LICENSE](LICENSE), unmodified.

- **Use is free, commercial use included.** The license puts no limit on who uses Yui or why.
  If you run a modified version as a network service, AGPL section 13 requires you to offer its
  source to its users.
- **Contributions** are accepted under the [Contributor License Agreement](CLA.md).
- **Commercial license:** Niway S.A.C. offers a separate license for proprietary use that
  cannot comply with AGPL; see [COMMERCIAL.md](COMMERCIAL.md) or write to
  [contacto@niway.dev](mailto:contacto@niway.dev).
- **Name and branding:** "Yui", the logo, the mascot and askyui.app are not licensed. See
  [TRADEMARKS.md](TRADEMARKS.md).
- Runtime components and model weights downloaded by the setup scripts keep their own licenses
  (recorded in [`docs/provenance-ledger.md`](docs/provenance-ledger.md)).
