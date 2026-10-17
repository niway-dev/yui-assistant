# Audit — Live session: questions over content larger than one screen (2026-10-17)

**Branch** `feat/home-v2-design` · **Head** `9160a77` · **Status of this document:** reviewed
**Method.** A Sonnet subagent read the code and drafted findings and design options
(`raw/live-multi-capture.md`); Fable re-read every cited line for the findings and confirmed
them. Nothing was run. Token figures are external estimates: the repo documents no image token
rules, and the app logs real usage per Ask (`ask.finished`), which is the number to trust.

**Scenario.** A technical interview whose code base or challenge spans several files or screens.
The person captures file 1, then file 2, then scrolls; the first Ask gives a starting point, the
next Ask must continue with the same files and the answer already given.

## Verdict in one minute

- **Today this scenario does not work, by design, not by accident.** Every Ask is stateless: one
  user message, exactly one image (`request.imageRef`), no earlier answer, no earlier capture, and
  for Analyze screen no transcript either. The 2026-09-11 design put "multi-capture tasks" out of
  scope and the vision roadmap says "an image used in an Ask belongs to that Ask".
- **Two things look like bugs to the person even before multi-capture exists:** the rail's
  "Capture" button and the composer's save-screenshot icon file a thread row that no Ask ever
  reads (F1), and the chord described as "assist me with a screenshot" sends the screen without
  the conversation, so the part of the problem the interviewer read aloud is lost (F3).
- **Recommended path:** an explicit "Continue" that reuses the previous Ask's evidence (image +
  answer) plus a small working set of captures, built on the multi-turn shape `runExplain`
  already uses; then capture-to-text as phase 2 so later Asks carry text instead of pixels and
  the local model can take part. Do not stitch images.
- The MVP is one PR: `imageRefs` (cap 4) + `priorAskId` on the request, the parent's evidence
  replayed as prior turns, rail Capture feeding a pending list, `imageRefs` persisted on every row.

## How it works today (verified)

- **Capture.** `desktopCapturer.getSources({ thumbnailSize: targetDisplay.size })`, then
  `toPNG()` (`apps/desktop/src/main/capture/screenshot-capture.ts:43-60`): the display's logical
  size, so a Retina panel is captured at half its physical pixels per axis. Raw PNG written to
  `<sessionDir>/screenshots/screenshot-<t>-<hex>.png`, no downscale, no cap, never deleted
  (`main/thread/screenshot-store.ts:48-62`). Files seen on this machine: 1512×982 and 1920×1080,
  0.37–1.73 MB.
- **Two capture paths.** Rail "Capture" / composer icon → `thread:capture-screenshot` → a
  `screen` event in the thread (`main/ipc/thread.ipc.ts:95-113`). Analyze screen / chord →
  `thread:capture-screenshot-for-ask` → saves the PNG and returns `{ imageRef }` only
  (`:115-123`); the panel sends one `analyze-screen` request with that ref
  (`features/ask/ask-panel.tsx:195-220`).
- **What goes into a request.** `imageRef = policy.image === "forbidden" ? null :
request.imageRef` (`main/ai/ask-session.ts:347`); one image part; one user message
  (`:375`). No earlier Ask, answer or capture. `analyze-screen` = profile instructions + typed text
  - the image, **no transcript, no notes** (`shared/source-policy.ts:38-45`). A typed `ask` may
    carry an image by policy (`:27`) but the composer never sends one (`ask-panel.tsx:191`).
- **No OCR.** `ScreenEvent.caption` exists and nothing writes it.
- **Providers.** Gemini `inlineData`; OpenAI `input_image` with `detail: "auto"`; Anthropic base64
  block with `cache_control` on the system prompt only; the local llama refuses any image
  (`llm-catalog.json` models are `accepts: ["text"]`). All three cloud adapters accept several
  image parts in one message, so multi-image needs no adapter work.
- **Unreadable image.** If the file cannot be read, the request goes out without it and the row
  still records `imageRef` and the "Screen" badge (`ask-session.ts:358-362`, `:536`).

## Findings

| ID               | Severity                                | Reviewer verdict      | Title                                                                                                                                   |
| ---------------- | --------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| F2               | gap, highest priority for this scenario | confirmed (by design) | Every Ask is stateless; a second capture cannot continue the first                                                                      |
| F1               | high                                    | confirmed             | Rail "Capture" and composer icon never reach the model                                                                                  |
| F3               | high                                    | confirmed             | Analyze screen drops the spoken half; hint copy says otherwise                                                                          |
| F4               | medium                                  | confirmed             | Unreadable screenshot dropped silently; row still claims it was sent                                                                    |
| F5               | medium                                  | confirmed             | Failed/interrupted/refused screen Ask loses its capture; retry re-captures                                                              |
| F6               | medium                                  | confirmed             | Chord ignored while streaming; rail Capture files an orphan                                                                             |
| F9               | medium once multi-image exists          | layout confirmed      | Images sit after changing text; no cache breakpoint; no order labels                                                                    |
| F7, F8, F10, F11 | low                                     | as in raw             | Resolution/format uncontrolled; no image budget; typed text wiped during capture; captures not aligned with transcript, PNGs accumulate |

### F2 — Stateless Asks

- **Where:** `ask-session.ts:375` (`messages: [{ role: "user", content }]`);
  `source-policy.ts:41` (`transcript: "none"` for `analyze-screen`); `bounded-transcript.ts:89`
  (ask and screen events never enter the transcript); the only multi-turn request is
  `runExplain` (`ask-session.ts:710-720`).
- **What fails:** capture `handler.ts`, Analyze; open `types.ts`, Analyze again: the second request
  holds only the second image. The model says what is missing or invents the first file.
- **Reviewer note:** this is a documented product boundary, not a defect in the code. It is listed
  first because it is the owner's scenario.

### F1 — Rail Capture never reaches the model

- **Where:** `features/widget-surface/widget-surface.tsx:127`
  (`onCapture={() => void window.api.thread.captureScreenshot()}`); `ask-panel.tsx:191` (typed Ask
  sends no `imageRef`); `ask-session.ts:347`. The 30-second "attach the latest screenshot"
  heuristic was removed on purpose (vision roadmap).
- **What fails:** two thumbnails appear above the composer; the person types "why does `parse()`
  fail?"; main sends transcript + notes + question with zero images and nothing says so.
- **Fix:** minimal: rename to "Save to thread"; better: make Capture feed the working set below.

### F3 — Screen Ask drops the conversation

- **Where:** `source-policy.ts:38-45`; `packages/i18n/messages/en.json:479` ("⌘/Ctrl + Shift +
  Enter: assist me with a screenshot"); `ask.ipc.ts` already validates `ask` + `imageRef`.
- **Fix:** an "include the conversation" path (context `ask` with an `imageRef`; the cutoff flow
  exists) and honest hint copy. Changes the vision roadmap's privacy table (a screen Ask would
  then send conversation).

### F4 / F5 / F6 — Captures lost around failures

- F4: `ask-session.ts:358-362` drops a null `imagePart` silently while `:536` sets
  `sources.image = imageRef !== null`. Yield an error before the provider call (`runExplain`
  already refuses at `:672-675`) and derive the badge from `imagePart !== null`.
- F5: the interrupted row (`ask-session.ts:418-430`) and the outcome row (`ask.ipc.ts:393-404`)
  carry no `imageRef`; the question returns to the input but the retry takes a fresh capture; the
  PNG stays orphaned. Persist `imageRef` on both rows and allow "retry with the same capture".
  Also: the Analyze button is not disabled for local text-only profiles, so the capture is taken
  and then refused.
- F6: `ask-panel.tsx:196` returns while `isAsking`; no feedback. Route the chord into the pending
  list and show "captured, included in your next Ask".

### F9 — Placement and labels (matters once images are re-sent)

- **Where:** `payload.ts:90-101` (transcript → `## Screenshot\n<path>` → question);
  `anthropic-provider.ts:135` (cache breakpoint on the system prompt only).
- **Fix when building continuity:** put stable evidence (captures or their text) in an earlier
  append-only turn with a breakpoint after it; label each capture "Capture 2 of 3, 10:42".
  Measure cache hits per ADR-0007 before claiming savings.

## Design options

External token estimates for one 1920×1080 / 1512×982 capture: Anthropic ~1.5k, OpenAI ~1.1k,
Gemini ~1.1–1.5k (rules not in the repo; unverified for the app's exact models). Text of one code
screen (50–70 lines) ~0.7–1.0k tokens. Text is therefore ~1.5–2× cheaper than pixels at 3
captures, not 10×; its real advantages are exactness for code, cacheability, no image-count
limits, and the local model.

| Option                                                        | Where it lives                                                                                                                                                                                | Cost per Ask, 3 captures                                                         | Verdict                                                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A. Working set of pinned captures, re-sent until cleared      | per-session list next to `captureForAsk`; `AskRequest.imageRefs`; loop in `ask-session.ts:347-362`; `AskEvent.imageRefs`; thread bubble, evidence, Explain                                    | ~3.3–4.7k image tokens every Ask, uncached unless moved before the volatile text | yes, small, as the user-facing control                                                                                |
| B. Capture-to-text once, carry text later                     | after `saveScreenshotPng` in `captureForAsk`: a vision call on the cheapest chain model (or local OCR); persist in `ScreenEvent.caption`; new `## Screen captures` section or an earlier turn | ~2.1–3k text tokens, cacheable; one-time extraction per capture                  | phase 2; the only option that works on the local text-only model; show the text so the person can check it            |
| C. Implicit conversation history (last K Asks as prior turns) | replace the single-message array at `ask-session.ts:372-379` with the `runExplain` shape                                                                                                      | ~2–3.5k with images only on the newest turn                                      | plumbing for D, but turn selection must be explicit (roadmap rule: a screenshot never appears under an unrelated Ask) |
| D. Explicit "Continue" reusing the previous evidence          | button/chord next to Analyze; `AskRequest.priorAskId`; main loads the parent via `readEvidence` and builds `[parent turn + image, parent answer, new turn + new capture]`                     | same as A at depth 3; ~2.5–3.5k with B for older links                           | **recommended**: explicit, honest badges, matches "never infer"                                                       |
| E. Stitch captures into one tall image                        | compositing step (needs `sharp` or an offscreen canvas)                                                                                                                                       | one image, but providers downscale tall images; same tokens, worse legibility    | rejected                                                                                                              |

**Recommendation.** Build D on top of a small A, then B as phase 2. Smallest MVP, one PR, no new
provider code:

1. `AskRequest.imageRefs?: string[]` (cap 4 in `isValidAskRequest`, `ask.ipc.ts`), keep
   `imageRef` working; `AskRequest.priorAskId?: string`.
2. In `runAsk`, when `priorAskId` names a completed `analyze-screen` Ask of this session, build
   messages as `runExplain` does: parent evidence (text + its images), parent answer, then the new
   turn with the new image(s) labelled "Capture N of M". Fail with a product error if any image is
   unreadable (closes F4).
3. Rail Capture and the chord during streaming add to a per-session pending list; a "Continue"
   toggle (on by default after an Analyze screen, "New problem" clears) feeds `priorAskId` +
   pending refs into the next Analyze (closes F1, F6).
4. Persist `imageRefs` on the `ask` event and on interrupted/outcome rows (closes F5); the thread
   bubble renders a small strip.
5. Same PR, per the docs rule: `desktop/flow/panel.mdx` (Screenshots table, source policy),
   `live-session.mdx` (what Capture means), status banner on the vision roadmap, and a new ADR
   amending "one image per Ask" (ADR text is never rewritten; a new decision gets a new ADR).
6. After the MVP: read `inputTokens` from `ask.finished` for 1, 2, 3 chained captures on each
   provider to replace the estimates above.

## Open questions for the owner

1. In the interview scenario, should screen Asks include the spoken transcript (F3)?
2. Is the rail "Capture" meant to be a thread record only, or should it feed the next Ask?
3. How many captures and Asks does a realistic challenge need? Decides whether re-sending images
   (A/D) is acceptable or B is required.
4. Should the local model ever be a target for screens? Only B makes that possible.
5. Naming: "thread" already means the live session log and the meeting thread; the working set of
   captures for one problem needs its own word before UI work.
6. Re-encode captures to JPEG/WebP for the request while keeping the PNG as the record? Needs a
   legibility check on a real code screenshot.

## Not verified

- Real image token counts per provider for the app's models.
- Legibility of code at the captured logical resolution versus `scaleFactor`-multiplied captures.
- Whether a packaged build on a 4K display produces PNGs that exceed any provider's per-image
  limit.

Raw findings, full option analysis and "Verified OK": `raw/live-multi-capture.md`.
