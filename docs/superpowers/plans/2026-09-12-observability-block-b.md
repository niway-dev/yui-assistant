# Observability Block B — opt-in PostHog telemetry

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Warnings, errors and a short allowlist of product events reach PostHog from the main process — but only when a build carries a project key, the person has turned telemetry on, and no confidential session is running — without any conversation content and without a network call in any test.

**Architecture:** A fourth `LogSink` registered beside the console and file sinks. It gates every record through four checks in a fixed order, strips `profileSlug`, and hands the rest to an injected PostHog client. The key arrives at build time through electron-vite's `MAIN_VITE_` env prefix; a missing key means the sink is never constructed. `AppSettings` gains `telemetryEnabled` (default `false`) and a `deviceId` minted once and persisted immediately.

**Tech Stack:** TypeScript, Bun, Turborepo, Electron 44.1.1, electron-vite, Vitest, React, `posthog-node`.

**Spec:** `docs/superpowers/specs/2026-09-12-observability-and-telemetry-design.md` section 6. Decision record: `docs/adr/0013-observability-and-opt-in-telemetry.md` (decisions 3 and 4).

## Global Constraints

- Everything committed is English. Spanish only as product copy in `packages/i18n/messages/es.json`.
- **No test may make a network call.** The PostHog client is always injected; tests use a fake that records calls.
- **No content reaches PostHog.** Records arrive at the sink already redacted by the allowlist in `redact.ts`; the sink additionally removes `profileSlug`. Do not add a key to `SAFE_STRING_KEYS` to make a telemetry field survive.
- **Logging never blocks, never throws, never changes behaviour** — the sink inherits that rule. A throwing client must not reach `log()`'s caller.
- **Telemetry is off unless all four gates pass.** Default `telemetryEnabled` is `false`.
- A new i18n key goes in BOTH catalogues; rebuild with `bun run build --filter=@invisible-assistant/i18n`.
- Commands: `bun run --cwd apps/desktop test`; from the repo root `bun run build --filter='@invisible-assistant/*'`, `bun run check-types`, `bun run verify`. **Compare the desktop FILE count, not only the test count** — a crashing test file silently drops out of the total instead of turning red.
- Lint `oxlint --deny-warnings`, formatter `oxfmt`.
- Never open, read, grep or copy anything under `cheating-daddy-cris/` or `kaipu-record-monorepo/`.

## Decisions this plan makes beyond the spec

1. **The key uses electron-vite's native env prefix.** `MAIN_VITE_POSTHOG_KEY` and `MAIN_VITE_POSTHOG_HOST` are read from `.env` and replaced statically into the main bundle as `import.meta.env.MAIN_VITE_*`. The spec names them `POSTHOG_KEY`/`POSTHOG_HOST`; the prefix is what electron-vite requires to expose a variable to main, and it keeps the repo's single-`.env` rule without a custom `define`. Only `index.ts` reads them; every other module takes the values as parameters so tests never touch the environment.
2. **Nothing sits in a queue.** The client is configured with `flushAt: 1` and `flushInterval: 0`. The spec's §6.4 says posthog-node "batches by default"; this deviates on purpose. `posthog-node` offers no way to discard a pending batch, so a batching client would still send queued events after someone turns telemetry off. Withdrawing consent must mean nothing further leaves. The volume here — warnings, errors and a handful of allowlisted events per ask — makes batching worthless anyway.
3. **Confidentiality is read once per session.** `CurrentSession` carries no `confidential` flag. The profile editor is locked while a session runs (D30), so a session's profile cannot become confidential mid-session; reading it once when the session starts is exact, not an approximation.
4. **`deviceId` is persisted the moment it is minted.** `SettingsStore`'s constructor reads but never writes, so a UUID produced as a default would change on every launch until something happened to call `update()`. A file with no valid `deviceId` is written back immediately after construction.

---

### Task 1: `telemetryEnabled` and a stable `deviceId`

**Files:**

- Modify: `apps/desktop/src/shared/types/settings.ts`
- Modify: `apps/desktop/src/shared/types/settings-validation.ts` (+ test)
- Modify: `apps/desktop/src/main/infrastructure/settings-store.ts` (+ test)
- Modify: `apps/desktop/src/renderer/src/test/fake-api.ts` and every test `settings()` helper that builds a full `AppSettings`

**Interfaces:**

- Produces: `AppSettings.telemetryEnabled: boolean`, `AppSettings.deviceId: string`.

**Rules:**

- `telemetryEnabled` defaults to `false`, is in `SETTINGS_PATCH_FIELDS` with a boolean validator, and is sanitised per field like its siblings.
- `deviceId` is **not** in `SETTINGS_PATCH_FIELDS`: the renderer may read it but can never set it. It must be a UUID (`/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i`). A missing or malformed stored value is replaced with `crypto.randomUUID()` from `node:crypto`.
- **After construction, if the value on disk was missing or invalid, write the file once**, so the id survives the next launch. A valid stored id is never rewritten.
- `update(patch)` must never change `deviceId`, even if a caller passes one through a cast.

- [ ] **Step 1: Tests**

`settings-store.test.ts`:

```ts
it("mints a deviceId on first launch and persists it, so a second store reads the same id", () => {
  const file = join(dir, "settings.json");
  const first = new SettingsStore(file, SHORTCUTS).get().deviceId;
  expect(first).toMatch(UUID_V4);
  expect(JSON.parse(readFileSync(file, "utf8")).deviceId).toBe(first);
  expect(new SettingsStore(file, SHORTCUTS).get().deviceId).toBe(first);
});

it("replaces a malformed stored deviceId and keeps a valid one untouched", () => {
  const file = join(dir, "settings.json");
  writeFileSync(file, JSON.stringify({ deviceId: "not-a-uuid" }));
  const repaired = new SettingsStore(file, SHORTCUTS).get().deviceId;
  expect(repaired).toMatch(UUID_V4);
  const mtime = statSync(file).mtimeMs;
  expect(new SettingsStore(file, SHORTCUTS).get().deviceId).toBe(repaired);
  expect(statSync(file).mtimeMs).toBe(mtime); // a valid id causes no rewrite
});

it("defaults telemetryEnabled to false and never lets update change deviceId", () => {
  const store = new SettingsStore(join(dir, "settings.json"), SHORTCUTS);
  expect(store.get().telemetryEnabled).toBe(false);
  const id = store.get().deviceId;
  store.update({ deviceId: "00000000-0000-4000-8000-000000000000" } as never);
  expect(store.get().deviceId).toBe(id);
});
```

`settings-validation.test.ts`: `validateSettingsPatch({ telemetryEnabled: true })` returns it; `"yes"` throws; a patch carrying `deviceId` has it silently dropped.

- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement** to satisfy the rules above.
- [ ] **Step 4: Verify** — `bun run --cwd apps/desktop test -- settings`, then `bun run check-types`.
- [ ] **Step 5: Commit** — `feat(desktop): an opt-in telemetry setting and a stable installation id`.

---

### Task 2: The PostHog sink

**Files:**

- Create: `apps/desktop/src/main/observability/posthog-sink.ts` (+ test)
- Modify: `apps/desktop/package.json` (`posthog-node` in `dependencies`, exact version)

**Interfaces:**

```ts
export const TELEMETRY_EVENT_ALLOWLIST: ReadonlySet<string>;
export interface TelemetryClient {
  capture(input: { distinctId: string; event: string; properties: Record<string, unknown> }): void;
  captureException(error: Error, distinctId: string, properties: Record<string, unknown>): void;
  shutdown(timeoutMs: number): Promise<void>;
}
export interface PostHogSinkOptions {
  client: TelemetryClient;
  getTelemetryEnabled: () => boolean;
  getDeviceId: () => string;
  isConfidentialSessionActive: () => boolean;
  appVersion: string;
  platform: string;
}
export interface PostHogSink extends LogSink { dispose(): Promise<void>; }
export function createPostHogSink(options: PostHogSinkOptions): PostHogSink;
export function createPostHogClient(key: string, host: string): TelemetryClient;
```

**Rules — the order of the gates is the contract:**

1. The sink only exists when a key was baked in. That check lives at the call site (task 3), not here.
2. `getTelemetryEnabled()` is `false` → drop. Read on every record, so turning it off takes effect on the very next one.
3. `isConfidentialSessionActive()` is `true` → drop, whatever the level.
4. The record's level is `warn` or `error`, **or** its `event` is in `TELEMETRY_EVENT_ALLOWLIST` → send. Anything else → drop. `debug` and non-allowlisted `info` never leave.

`TELEMETRY_EVENT_ALLOWLIST` is exactly: `app.started`, `ask.finished`, `ask.timeout`, `explain.finished`, `recap.finished`. It is a list, deliberately short, so a new log line cannot start shipping to the cloud by accident.

**What is sent:** `distinctId` is `getDeviceId()`. Properties are the record's `fields` with `profileSlug` removed, plus `product: "invisible-assistant"`, `surface: "desktop"`, `appVersion`, `platform`, `level`, and `origin`. A record carrying `err` goes through `captureException` with a reconstructed `Error` whose `message`, `name` and `stack` come from the record — already capped and scrubbed by `log()`. Every other sent record goes through `capture` with the record's `event` as the event name.

**Failure:** every client call is wrapped; a throw is swallowed and counted, never re-thrown, never retried, never logged back through `log()` (that would recurse through this sink).

**`createPostHogClient`:** constructs `new PostHog(key, { host, flushAt: 1, flushInterval: 0 })` and adapts it to `TelemetryClient`. It is the ONLY place `posthog-node` is imported, and no test calls it.

**`dispose`:** `client.shutdown(2_000)`, swallowing any failure, so a slow network cannot hold the app open.

- [ ] **Step 1: Tests** in `posthog-sink.test.ts`, all against a recording fake `TelemetryClient`:
  - telemetry off → a `warn`, an `error` and an allowlisted `info` all send nothing;
  - on, confidential session active → an `error` sends nothing;
  - on, not confidential → `debug` and a non-allowlisted `info` send nothing; a `warn` is captured; an `error` with `err` goes to `captureException` with the record's message and stack; an allowlisted `info` is captured by its event name;
  - `profileSlug` is absent from every sent property set, and `product`, `surface`, `appVersion`, `platform`, `level` and `origin` are present;
  - `distinctId` is the device id;
  - a client whose `capture` throws does not throw out of `write`;
  - flipping `getTelemetryEnabled` to `false` stops the next record — the gate is read per record, not cached;
  - `dispose` calls `shutdown(2000)` and resolves even when it rejects.
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement.** Add `posthog-node` with an exact version to `apps/desktop/package.json` `dependencies`, run `bun install`.
- [ ] **Step 4: Verify** — targeted tests, then `bun run --cwd apps/desktop build`. **The build must succeed and the main bundle must load `posthog-node`** — this repo already met one runtime package that bundled fine and failed only at `require` time (`@tanstack/ai`, see the comment in `electron.vite.config.ts`). Confirm with `node -e "require('posthog-node')"` from `apps/desktop`, and if it fails, apply the same `externalizeDepsPlugin({ exclude })` treatment and say so.
- [ ] **Step 5: Commit** — `feat(desktop): a PostHog log sink that sends nothing unless four gates pass`.

---

### Task 3: Wiring — the key, the confidentiality flag, and shutdown

**Files:**

- Modify: `apps/desktop/src/main/index.ts`
- Modify: `apps/desktop/src/main/observability/install.ts` (+ test)
- Create: `apps/desktop/src/main/observability/confidential-session.ts` (+ test)
- Modify: `apps/desktop/src/env.d.ts` or the main process's existing env typing (whichever declares `import.meta.env`; create `src/main/env.d.ts` if none exists)
- Modify: `.env.example` at the repo root if one exists, otherwise `apps/desktop/.env.example`

**Interfaces:**

```ts
// confidential-session.ts
export interface ConfidentialSessionTracker {
  onSessionStarted(profileSlug: string): Promise<void>;
  onSessionClosed(): void;
  isActive(): boolean;
}
export function createConfidentialSessionTracker(
  readConfidential: (profileSlug: string) => Promise<boolean>,
): ConfidentialSessionTracker;
```

**Rules:**

- The tracker reads the profile's `confidential` flag once when a session starts, holds it until the session closes, and **defaults to `true` (treated as confidential) while that read is in flight or if it fails**. A telemetry gate must fail closed: an unreadable profile is not evidence that it is safe to send.
- `installLogging` gains an optional `telemetry?: { client: TelemetryClient; getTelemetryEnabled; getDeviceId; isConfidentialSessionActive }`. When present it registers the PostHog sink behind the same idempotence guard as everything else, and its `dispose` joins the bounded `before-quit` flush. When absent, nothing about telemetry is constructed.
- `index.ts` constructs the client **only when `import.meta.env.MAIN_VITE_POSTHOG_KEY` is a non-empty string**, with `MAIN_VITE_POSTHOG_HOST` defaulting to `https://us.i.posthog.com`, and wires the tracker to the existing session start and close hooks.
- Declare both variables in the env typing so `tsc` knows them.
- Add both, commented out and empty, to the `.env.example`, with one line saying the app sends nothing without a key AND an opt-in.

- [ ] **Step 1: Tests**
  - tracker: inactive with no session; active for a confidential profile; inactive for a non-confidential one; **active while the read is pending**; active when the read rejects; inactive again after close;
  - `installLogging` with no `telemetry` option registers no PostHog sink; with it, registers exactly one, and a second `installLogging` call still leaves exactly one.
- [ ] **Step 2–4:** implement, then `bun run --cwd apps/desktop test` and `bun run check-types`.
- [ ] **Step 5: Commit** — `feat(desktop): wire telemetry to a build-time key and fail closed on confidentiality`.

---

### Task 4: The Settings row

**Files:**

- Modify: `apps/desktop/src/renderer/src/features/settings/settings-page.tsx` (+ test)
- Modify: `packages/i18n/messages/en.json`, `es.json`

**Rules:**

- A row with a toggle bound to `telemetryEnabled`, off by default, labelled `settings.telemetry`.
- One hint sentence, `settings.telemetryHint`, that must be true on its own. English: `Sends anonymous error reports and usage counts to help fix problems. Never your conversations, screen, notes or profile. Off unless you turn it on.` Spanish: `Envía informes de errores y conteos de uso anónimos para ayudar a corregir problemas. Nunca tus conversaciones, pantalla, notas ni perfil. Desactivado salvo que lo actives.`
- The row links nothing.
- **When the build carries no key, the row still renders** — hiding it would make the setting's existence depend on how the app was built. It says nothing about keys; with no key the toggle simply has no effect, which is the safe outcome.

- [ ] **Step 1: Tests** — the toggle renders off; toggling calls `settings.update({ telemetryEnabled: true })`; the hint's text is the i18n value.
- [ ] **Step 2–4:** implement, rebuild i18n, `bun run --cwd apps/desktop test`, `bun run --cwd packages/i18n test`.
- [ ] **Step 5: Commit** — `feat(desktop): a telemetry toggle in Settings, off by default`.

---

### Task 5: Gate, records, and the manual check

- [ ] `bun run build --filter='@invisible-assistant/*' && bun run verify` → exit 0. Record the desktop FILE count and test count.
- [ ] Manual, if a key is available: set `MAIN_VITE_POSTHOG_KEY` in `.env`, `bun run dev`, leave telemetry off and cause a warning — confirm nothing arrives in PostHog; turn it on and repeat — confirm it arrives with `product`, `surface`, `appVersion` and no `profileSlug`; start a session on a confidential profile and repeat — confirm nothing arrives. **If no key is available, say so plainly and do not claim any of it.**
- [ ] Append `## Observability block B — opt-in telemetry` to `docs/progress.md`: what was built, the four gates in order, the four decisions above, the gate table, and exactly what was and was not verified.
- [ ] Update spec §6.2 and §6.4 in place to record decisions 1 and 2, and ADR-0013's status line to `accepted (blocks A and B implemented)`.
- [ ] Commit — `docs(desktop): record observability block B`.

## Self-review against the spec

§6.1 main-only `posthog-node` → Task 2. §6.2 gates 1–4 → Tasks 2 and 3, order pinned by tests. §6.3 `distinctId`, super-properties, `profileSlug` stripped, errors via `captureException` → Task 2. §6.4 shutdown cap → Tasks 2 and 3; batching deliberately replaced (decision 2). §6.5 settings and the row → Tasks 1 and 4. §7 acceptance lines for telemetry → Task 2's tests plus Task 5's manual check.
