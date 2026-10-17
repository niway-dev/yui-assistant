# Live multi-capture continuity: audit (screenshots, vision context, multi-step Asks)

Branch `feat/home-v2-design`, read-only audit. Paths are relative to the repo root;
`apps/desktop/src` is abbreviated `D/`, `packages/overlay-core/src` is `OC/`.
Scenario: a technical interview where the code base or the challenge spans several files or
screens, and the next Ask must continue the same body of information.
Out of scope (sibling audit): long-call memory and token cost in general.

Method: code read only. The one empirical input is the PNG files already on disk under
`~/Library/Application Support/desktop/sessions/*/screenshots/` (17 files, dimensions and
sizes read with `file`/`stat`). Image token costs are NOT documented anywhere in the repo
(grep for "image token", "per image", "media_resolution", "detail" finds nothing in docs or
code); every token figure below is an external estimate and is labelled as such.

---

## 1. How it works today

- **Three capture paths, one function.** All call `captureScreenshot(displayId)`
  (`D/main/capture/screenshot-capture.ts:35`): `desktopCapturer.getSources` with
  `thumbnailSize: targetDisplay.size` (`:43-46`), then `thumbnail.toPNG()` (`:60`). Display =
  the rail's session pick, else the Settings default (`D/main/capture/session-display.ts:34-39`).
- **Storage.** PNG, no re-encode, no downscale, no size cap, written to
  `<sessionDir>/screenshots/screenshot-<t>-<4 random bytes>.png`
  (`D/main/thread/screenshot-store.ts:48-62`, name from `OC/screenshot-ref.ts:28-30`). Nothing
  ever deletes them (no `rm`/`unlink` in `D/main/session/*.ts`). Observed on disk: 1512x982
  (the laptop panel at its logical size) and 1920x1080, 0.37 to 1.73 MB each. So a Retina
  display is captured at its logical size, about half the physical pixels per axis. The
  capture is the whole display, with no window or region choice.
- **Standalone capture** (rail "Capture", composer "Save a screenshot to the thread" icon, the
  global chord with no session): `thread:capture-screenshot` appends a `screen` event
  (`D/main/ipc/thread.ipc.ts:95-113`; rail `D/renderer/src/features/widget-surface/widget-surface.tsx:127`;
  composer `D/renderer/src/features/ask/ask-panel.tsx:272-275`). It appears in the thread and is
  **never read by any Ask** (see F1).
- **Capture for an Ask** (Analyze screen button, composer chord, global chord during a session):
  `thread:capture-screenshot-for-ask` saves the PNG and returns only `{ imageRef }`, with no
  `screen` event (`thread.ipc.ts:115-123`). The panel then sends one `analyze-screen` request
  carrying that single ref (`ask-panel.tsx:195-226`).
- **Which screenshots go into a request: exactly one, the one in `request.imageRef`.** Not "latest
  in session", not "all since the last Ask". `ask-session.ts:347`
  (`const imageRef = policy.image === "forbidden" ? null : (request.imageRef ?? null)`), one
  `imagePart` (`:356-362`), one user message (`:375`
  `messages: [{ role: "user", content }]`). `AskRequest.imageRef` is a single string
  (`D/shared/types/ask.ts:33`).
- **Prior turns: none.** A previous Ask's answer and image are never included. The only
  multi-turn request in the codebase is `runExplain` (`ask-session.ts:710-720`), which replays one
  parent Ask.
- **What a request can contain by action** (`D/shared/source-policy.ts:12-55`): `analyze-screen` =
  profile instructions + typed text + the image; **no transcript, no notes** (`:38-45`). `ask`
  (context) = instructions + notes + bounded transcript (last 15 min, 40 turns, 16k chars,
  speech and gap events only: `OC/bounded-transcript.ts:45-53, 89`) with `image: "optional"`
  (`source-policy.ts:27`), but the composer never sends an image with an `ask`
  (`ask-panel.tsx:191`).
- **No OCR / text extraction anywhere.** Image only. `ScreenEvent.caption` exists
  (`OC/session-context.ts:49`) but no code in `D/main` ever writes one.
- **Payload order** `transcript -> "## Screenshot\n<relative path>" -> question`
  (`OC/payload.ts:90-101`); the path string is the only text label the model gets. In the
  content array the text part is first, the image second (`ask-session.ts:356, 361`).
- **Per provider** (the app builds `{type:"image", source:{type:"data", value:base64, mimeType}}`
  at `D/main/ai/chat-provider.ts:224-237`; no `detail`, resolution or size option is ever set):
  - Gemini: `inlineData { mimeType, data }` (`D/main/ai/gemini-text-adapter.ts:277-280`), no
    `mediaResolution`.
  - OpenAI: `input_image` with `detail: "auto"` by default, image sent as a data URL
    (`node_modules/.bun/@tanstack+openai-base@0.12.3+*/.../responses-text.js:1510-1514`).
  - Anthropic: base64 `image` block, `media_type` from the mime
    (`.../@tanstack+ai-anthropic@0.19.4+*/.../adapters/text.js:306-310`); `cache_control` is set on
    the system prompt only (`D/main/ai/anthropic-provider.ts:135`).
  - Local llama: all 5 catalog models are `accepts: ["text"]`
    (`D/shared/models/llm-catalog.json:18,34,50,89,98`); any request with an image is refused
    with `LOCAL_IMAGE_MESSAGE` before llama-server is called (`D/main/reasoning/local-provider.ts:62-65,
221-233`). The local path never sees images.
- **Evidence for Explain** stores one `imageRef` (`D/main/ai/evidence-store.ts:27`); the durable
  `ask` event and the thread projection carry one `imageRef`/`attachedScreenshot`
  (`OC/session-context.ts:65-66`, `OC/thread-view.ts:141`, `D/renderer/src/features/thread/ask-bubble.tsx:134-136`).
- **What the user can do today to say "this belongs with the previous one": nothing.** There is
  no grouping, tag, "add to", or multi-select. The spec set this aside on purpose
  ("multi-capture tasks" out of scope, `docs/specs/2026-09-11-assist-and-prompt-redesign-design.md:36-37`)
  and the vision roadmap states "An image used in an Ask belongs to that Ask"
  (`docs/specs/2026-09-10-contextual-vision-ask-roadmap.md:53`).
- **`ask-cutoff` is audio only.** It freezes VAD frame indexes per channel for the transcript
  barrier (`D/main/ipc/ask-cutoff.ipc.ts:11-91`) and `analyze-screen` skips it
  (`source-policy.ts:44`, `waitForCutoff: false`). It has no relation to screenshots.

---

## 2. Findings

### F1 — Rail "Capture" and the composer's save-screenshot icon never reach the model

- **Severity:** high
- **Status:** CONFIRMED
- **Where:** `D/renderer/src/features/widget-surface/widget-surface.tsx:127`
  `onCapture={() => void window.api.thread.captureScreenshot()}`;
  `ask-panel.tsx:191` `ask({ profileSlug, action: "ask", question: submittedQuestion, mode })`
  (no `imageRef`); `ask-session.ts:347` takes the image only from `request.imageRef`.
- **Failure scenario:** during the interview the user presses the rail's "Capture" for file 1 and
  file 2 (both thumbnails appear in the thread right above the composer), then types "why does
  `parse()` fail?" and presses Enter. Main sends a context Ask: transcript + notes + question,
  **zero images**. The answer's source badges would read "Live call" and "Profile" with no
  "Screen" (`ask-session.ts:533-537`), but nothing at the moment of asking tells the user their two
  captures were ignored, and the rail label is just "Capture" (`packages/i18n/messages/en.json:705`).
  The 30-second heuristic that used to attach the latest screenshot was deleted on purpose
  (`docs/specs/2026-09-10-contextual-vision-ask-roadmap.md:140`), so there is no replacement.
- **Suggested fix:** minimal: rename the rail control and tooltip to say it only files a picture
  in the thread ("Save to thread"), or, better, make the rail Capture add to the working set from
  Section 3 (so "Capture" means "this is for the next Ask").

### F2 — Every Ask is stateless: a second capture cannot continue the first

- **Severity:** critical (this is the scenario)
- **Status:** CONFIRMED
- **Where:** `ask-session.ts:375` `messages: [{ role: "user", content }]`;
  `source-policy.ts:41` `transcript: "none"` for `analyze-screen`;
  `OC/bounded-transcript.ts:89` `.filter((event) => isGapEvent(event) || (isSpeechEvent(event) && !event.echo))`
  (ask events and screen events are not in the transcript either);
  `OC/core-instructions.ts:78-81` `ANALYZE_SCREEN_INSTRUCTION` ("Solve or answer what is on the
  screen ... If the task is not readable, say what is missing").
- **Failure scenario:** capture 1 shows `handler.ts`; Analyze screen gives an answer. The user
  scrolls or opens `types.ts` and presses Analyze screen again. The request holds only the second
  image: no first image, no first answer, no transcript. The model either says what is missing
  (the file it never received) or invents the other file's contents. The user has to re-capture
  and re-ask from scratch each time, and cannot say "continue".
- **Suggested fix:** minimal: see Section 3, MVP.

### F3 — Analyze screen drops the spoken half of the problem, and the hint text says otherwise

- **Severity:** high
- **Status:** CONFIRMED (policy is documented; the copy is misleading; the unreachable combination is real)
- **Where:** `source-policy.ts:38-45` (`profileMaterial: false`, `transcript: "none"`);
  `en.json:479` `"... ⌘/Ctrl + Shift + Enter: assist me with a screenshot"`;
  `ask-panel.tsx:191` (typed Ask never attaches an image) while `source-policy.ts:27` already
  allows `ask` + `image: "optional"`.
- **Failure scenario:** the interviewer reads the challenge aloud and shows a partial prompt. The
  user presses the chord described as "assist me with a screenshot". Main sends the screen only;
  the transcript (with the aloud part: constraints, input sizes, the actual question) is absent.
  The backend can send "transcript + image" (context `ask` with `imageRef`, validated at
  `D/main/ipc/ask.ipc.ts:197-204`) but no UI path produces it.
- **Suggested fix:** minimal: add an "Include the conversation" path to the screen Ask (reuse the
  context-mode `ask` with an `imageRef`; the cutoff flow already exists), and fix the hint to say
  "analyze the screen (no conversation)".

### F4 — An unreadable screenshot is dropped silently, and the record still claims it was sent

- **Severity:** medium
- **Status:** CONFIRMED in code; trigger frequency HYPOTHESIS (rare)
- **Where:** `ask-session.ts:358-362`
  `imagePart = dataUrl ? parseDataUrl(dataUrl) : null; if (imagePart) content.push(imagePart);`
  then `:536` `image: imageRef !== null` and `:573` `...(imageRef ? { imageRef } : {})`.
  Compare `runExplain` which refuses (`:672-675`).
- **Failure scenario:** the session closes between capture and read (`D/main/index.ts:556-560`
  returns `null` with no screenshots root), or the file is gone. The `analyze-screen` check at
  `:198` passes (the ref string is non-empty), the provider gets "Solve what is on the screen" with
  no image, and the saved row shows the "Screen" badge ("The assistant was sent the screenshot")
  on an answer that never saw one.
- **Suggested fix:** when `imageRef` is set and `imagePart` is `null`, yield an error before the
  provider call (same wording family as `SCREENSHOT_UNAVAILABLE`), and derive `sources.image`
  from `imagePart !== null`.

### F5 — A failed, interrupted or refused screen Ask loses its capture

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `ask-session.ts:420-429` (`appendInterrupted` writes the row with no `imageRef`);
  `ask.ipc.ts:395-403` (outcome row for error/refused/cancelled, no `imageRef`);
  `ask-panel.tsx:341-348` (only the question text returns to the input; the comment says the image
  half "arrives in PR 2"). Local text-only profile: `local-provider.ts:62-65`. First-chunk limit
  `D/main/ai/ask-deadlines.ts:10` (20 s), overall 120 s (`:13`).
- **Failure scenario:** the user captures file 2, the model times out at 20 s (or the profile
  uses a local text-only model, which refuses every image Ask _after_ the capture was taken: the
  Analyze button is not disabled for local profiles, `ask-panel.tsx:384-393`). The thread row has
  no screenshot, the question returns to the input, and retry takes a **fresh** capture: if the
  user scrolled in the meantime, the original view is gone. The PNG stays on disk unreferenced by
  any event.
- **Suggested fix:** add `imageRef` to the interrupted/outcome rows (it is already a plain
  string), and let the retry reuse it (a "Retry with the same capture" path), or at least keep
  the last `imageRef` in panel state until the next successful Ask.

### F6 — The capture chord is silently ignored while an answer streams; the rail Capture files an orphan instead

- **Severity:** medium
- **Status:** CONFIRMED
- **Where:** `ask-panel.tsx:196`
  `if (isDisabled || !profileSlug || isAsking || captureInFlight.current) return;` and
  `:413, :428` (input disabled while asking); `thread.ipc.ts:127` (standalone capture has no such
  guard).
- **Failure scenario:** the first answer is streaming and the user has already scrolled to file 2.
  Pressing the chord does nothing: no capture, no queue, no "busy" feedback (`captureFailed` is
  not set). Pressing the rail's Capture works, but files an unattached `screen` row (F1) that the
  in-flight request (already assembled) will never contain and the next Ask will not pick up
  either. The input is also disabled during streaming, so the follow-up question cannot be typed
  ahead.
- **Suggested fix:** while streaming, route chord/Capture into the working set (Section 3) instead
  of dropping it, and show a short "captured, will be included in your next Ask" notice.

### F7 — Capture resolution and format are uncontrolled (legibility, then token cost)

- **Severity:** low
- **Status:** CONFIRMED for observed dimensions; effect on code legibility HYPOTHESIS
- **Where:** `screenshot-capture.ts:43-46` (`thumbnailSize: targetDisplay.size`, logical size);
  `screenshot-store.ts:59` (raw PNG written, no recompress); `chat-provider.ts:233-236` (no
  `detail`/`mediaResolution` ever passed; OpenAI falls back to `detail: "auto"`).
- **Failure scenario:** on the laptop panel a screenshot is 1512x982, i.e. half the physical
  pixels per axis; small code text in a dense IDE may be harder to read exactly (the output the
  owner cares about is exact code). Providers also resample larger inputs on their side, which
  the app cannot see or tune.
- **Suggested fix:** minimal: multiply `thumbnailSize` by `display.scaleFactor` (and then
  downscale deliberately to the target long edge), and expose one internal constant for provider
  detail. Verify with a real code screenshot before changing, because it raises tokens.

### F8 — No image budget or guard exists; plain multi-image would hit limits and cost fast

- **Severity:** low today, medium once more than one image is sent
- **Status:** HYPOTHESIS (provider limits are external, not in the repo)
- **Where:** `OC/provider-port.ts:20` ("text plus one optional image") and `:74`
  ("v1 sends exactly one user message per Ask"); no count/size/dimension check in
  `ask-session.ts:358-370` (it even decodes the base64 again only to log the length, `:367-370`).
- **Failure scenario:** 17 local captures measured 0.37 to 1.73 MB (PNG), so 3 captures are
  about 5 MB raw and about 7 MB as base64: fine. 10 captures of busy IDE screens (about 17 MB raw,
  about 23 MB base64) would plausibly exceed a 20 MB inline-data request cap on Gemini and push
  against per-request limits elsewhere (limits to be verified per provider and model; not in the
  repo). Nothing in the code would say no or degrade gracefully.
- **Suggested fix:** when multi-image lands, cap the count (4), re-encode to JPEG/WebP for the
  request (3 to 5x smaller for screens), and fail with a product sentence rather than a provider
  error.

### F9 — Image placement defeats prompt caching, and multiple images would have no order labels

- **Severity:** medium (becomes real with multi-image)
- **Status:** layout CONFIRMED; provider cache behaviour HYPOTHESIS
- **Where:** `OC/payload.ts:90-101` (`transcript -> image -> question`, the transcript changes every
  Ask); `anthropic-provider.ts:135` (`cache_control` on the system prompt only);
  `payload.ts:94-96` (`## Screenshot\n<path>` is the only label).
- **Failure scenario:** any images that are re-sent each Ask are re-billed at the full input price
  because they sit after changing text and are not marked cacheable. With 3 images re-sent over 8
  Asks, that is 24 image payloads paid in full. The model also cannot tell capture order or which
  file is which (only a timestamped path, `screenshot-<t>-<hex>.png`).
- **Suggested fix:** put stable evidence (captures or their text) in an append-only earlier turn,
  add a cache breakpoint after it, and label each capture ("Capture 2 of 3, taken 10:42").
  Verify cache hits per ADR-0007 before claiming savings.

### F10 — Typing while the capture is in flight is lost

- **Severity:** low
- **Status:** CONFIRMED (by reading)
- **Where:** `ask-panel.tsx:207` reads `question` from the callback closure created at click time;
  `:216` `setQuestion("")` runs when the capture resolves.
- **Failure scenario:** the user presses Analyze screen, keeps typing a sentence while the
  capture resolves (a few hundred ms to seconds), and the later characters are neither sent nor
  kept: they are wiped at `:216`.
- **Suggested fix:** read the latest input through a ref at send time, or disable the input
  while `captureInFlight`.

### F11 — Captures are not aligned with the transcript; screenshots accumulate forever

- **Severity:** low
- **Status:** HYPOTHESIS (effect on answer quality not measured)
- **Where:** `OC/bounded-transcript.ts:89` (screen events never enter the transcript);
  `ask-panel.tsx:195-226` (capture happens before `ask()`; `use-ask.ts:227-232` requests the cutoff
  afterwards, but only for actions that wait for one); `screenshot-store.ts` (no deletion).
  On disk: four consecutive PNGs of the same session have nearly identical sizes
  (`1010648`, `1010665`, `1010665`, `1010665` bytes), which suggests unchanged screens saved
  repeatedly (not diffed).
- **Failure scenario:** if "transcript + image" is added (F3), the model cannot relate what was
  said to which capture was on screen; and a long interview session leaves every PNG on disk
  (interview code included) until the session folder is removed.
- **Suggested fix:** interleave a marker line into the bounded transcript for each included
  capture ("[screen capture 2 taken here]"), and skip saving a capture whose bytes hash equals the
  previous one.

---

## 3. Design options for "continuity across captures"

Common facts. Token estimates are **external rules, not in the repo**, for a 1920x1080 or
1512x982 capture; the app's own models (`gemini-3.8-flash`, `gpt-6.1-sol`, `claude-sonnet-5-5`:
`OC/reasoning-selection.ts:133,204,235`) may use different image accounting, so measure with
the provider usage that `ask.finished` already logs (`ask-session.ts:469-481`) before deciding.

| Provider    | Estimated tokens per capture (external rule)                                                                                            | Estimate for 3 captures per Ask |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Anthropic   | about width x height / 750, after the provider downsizes to about 1.15 MP: roughly 1.5k                                                 | about 4.5k                      |
| OpenAI      | high-detail tile rule: fit 768 px short side, 512 px tiles, 170 per tile + 85: about 1.1k (`detail:"auto"` picks high for large images) | about 3.3k                      |
| Gemini      | 2.x rule: 258 per 768 px tile, about 6 tiles: about 1.5k; 3.x with a default media resolution: about 1.1k (unverified)                  | about 3.3k to 4.7k              |
| Local llama | not supported (text-only models)                                                                                                        | n/a                             |

Text of one code screen (about 50 to 70 lines) is roughly 0.7 to 1.0k tokens (my estimate,
not measured). Text is therefore about 1.5 to 2x cheaper than the image at 3 captures, not 10x;
its real advantages are exactness for code, caching, a count that does not hit image limits, and
working on local text-only models.

All three cloud adapters already accept several image parts in one user message (`content` is an
array: `chat-provider.ts:224-237`; Gemini maps each part, `gemini-text-adapter.ts:268-283`), so
multi-image needs no new adapter. Only the `ProviderRequest` doc comments say "one image".

### Option A — Working set of pinned captures, re-sent until unpinned

- **Where:** a per-session list in main next to `captureForAsk` (`thread.ipc.ts:115-123`); the
  request becomes `AskRequest.imageRefs: string[]` (`D/shared/types/ask.ts:33`), validated at
  `ask.ipc.ts:197-204`; loop over refs in `ask-session.ts:347-362`; `AskEvent.imageRefs`
  (`OC/session-context.ts:66`), `thread-view.ts:141`, `ask-bubble.tsx:134`,
  `evidence-store.ts:27`, `runExplain` (`ask-session.ts:668-676`).
- **Cost per Ask (3 captures):** about 3.3k to 4.7k image tokens every Ask (see table), growing
  per capture added; no prompt-cache benefit unless images move before the volatile text (F9).
- **UX cost:** low to medium: a chip strip ("3 captures", remove one, "New problem" clears).
- **Provider support:** Gemini, OpenAI, Anthropic yes; local no (still refuses, F5).
- **Risk:** repeated cost; stale captures re-sent after the user moved on; needs a count and byte
  cap; thread rendering and Explain replay must handle a list.

### Option B — Capture-to-text once, carry text in later Asks

- **Where:** after `saveScreenshotPng` in `captureForAsk` (`thread.ipc.ts:120`) call a new
  `main/ai/capture-text.ts` (vision call on the cheapest chain model; or local OCR: macOS Vision
  through a native helper, or tesseract/WASM, which is weak on code). Persist next to the PNG or
  in the existing but unused `ScreenEvent.caption` field (`OC/session-context.ts:49`). Feed it
  through a new "## Screen captures" section in `assembleVolatileSuffix` (`OC/payload.ts:91`) or
  as an earlier turn.
- **Cost per Ask (3 captures):** about 2.1k to 3k text tokens, cacheable if append-only; plus a
  one-time vision call per capture (about 1.5k in and about 0.8k out, estimates) paid at capture
  time, not at Ask time.
- **UX cost:** low if automatic, but a capture's text is not ready instantly (a second or two of
  extraction) and a misread character is silent; show the extracted text so the user can verify.
- **Provider support:** every provider, **and local llama**, which gains screen understanding for
  the first time. Confidential profiles keep the existing cloud hard stop; the local path becomes
  viable for screens.
- **Risk:** extraction errors in code (indentation, similar glyphs) are worse than the model
  reading pixels; layout, diagrams and UI state are lost; the extraction call adds a second
  provider round trip and failure mode.

### Option C — Conversation history: previous Asks (answer + capture) as prior turns, capped

- **Where:** in `runAsk`, replace the single-message array at `ask-session.ts:372-379` with the
  `runExplain` shape (`:710-720`: user, assistant, user), built from the last K completed Asks of
  the session. The event log is already read there for the transcript (`:282-298`); `analyze-screen`
  currently skips the read, so enable it for this path. Older turns carry a text placeholder or
  caption (Option B) instead of their image.
- **Cost per Ask (3 captures):** previous answers are about 0.3k to 0.8k tokens each; with images
  kept only for the newest turn plus text for older ones, about 2k to 3.5k. Stable earlier turns
  are cacheable (OpenAI and Gemini cache automatically above their minimum prefix; Anthropic needs
  an explicit breakpoint after the history).
- **UX cost:** none to the user; but it is implicit, which conflicts with the roadmap rule that a
  screenshot never appears under an unrelated Ask (`2026-09-10-contextual-vision-ask-roadmap.md:53`).
- **Provider support:** all cloud; the local model gets text turns only.
- **Risk:** history from an unrelated earlier problem pollutes the next question; needs a "new
  problem" boundary or it grows unbounded.

### Option D — Explicit "Continue" affordance reusing the previous evidence set

- **Where:** a button/chord "Continue" next to Analyze screen (`ask-panel.tsx:384-393`), sending
  `AskRequest.continueFromAskId`. Main loads the parent's snapshot with `readEvidence`
  (`evidence-store.ts:59`) and builds `[parent user turn + its image(s), parent answer, new capture
  - typed question]`, the exact `runExplain` mechanics (`ask-session.ts:647-720`) with a new capture
    appended. Each continuation's own snapshot lists its parent, so chains of depth N are replayable.
- **Cost per Ask (3 captures):** the chain re-sends earlier images unless collapsed: about 4.5k
  at depth 3 plus answers, same as A; with Option B text for earlier links, about 2.5k to 3.5k.
- **UX cost:** low: one explicit gesture, honest badges ("continues the previous answer"), and no
  guessing; matches the product's "never infer" stance.
- **Provider support:** all cloud; local only after Option B.
- **Risk:** depth growth needs a cap; forking (continue from an older answer) needs a rule; two
  Asks in flight is already prevented by `isAsking` (`ask-panel.tsx:196`).

### Option E — Stitch consecutive captures into one tall image

- **Where:** `captureForAsk` (`thread.ipc.ts:115-123`) plus an image-compositing step (needs a
  library such as `sharp`, or an offscreen canvas window; `nativeImage` alone cannot compose).
- **Cost per Ask:** one image, but a tall image is downscaled by the provider (long edge limit
  about 1568 px on Anthropic, tile caps elsewhere), so 3 stitched screens cost about the same tokens
  as 3 separate ones while losing text resolution; no saving.
- **UX cost:** low; **provider support:** all cloud; local no.
- **Risk:** worst legibility for code, the thing the owner needs exact; a new native dependency.
  Not recommended.

### Recommendation

Build **D on top of a small A**, then add **B** as phase 2.

1. D alone is explicit and small, and it fixes F2 directly (the next Ask sees the earlier image and
   the earlier answer). A minimal working set (a chip strip of captures taken since the last
   "New problem") gives the user the control that "this belongs with the previous one" requires
   and lets the thread show which captures an answer used.
2. B is the cost and robustness step: it makes later Asks carry text instead of pixels, enables
   the local model for screens, and gives a text artifact the user can check for exactness. Do it
   after the evidence chain exists, so extraction results have somewhere to live.
3. C is the plumbing D needs (multi-turn build), but turn selection must be explicit (D), not
   implicit.
4. Reject E.

### Smallest MVP step

One PR, no new provider code and no extraction:

- `AskRequest.imageRefs?: string[]` (cap 4 enforced in `isValidAskRequest`, `ask.ipc.ts:197-204`),
  keeping `imageRef` working; `AskRequest.priorAskId?: string`.
- `ask-session.ts`: when `priorAskId` is set and the parent is a completed `analyze-screen` Ask of
  this session, build messages as in `runExplain` (`:710-720`): parent evidence (text + its image),
  parent answer, then the new user turn with the new image(s) labelled "Capture N of M". Fail with a
  product error if any image is unreadable (F4 fix, same PR).
- Rail "Capture" and the chord during streaming add to a per-session pending list in the panel
  (fixes F1 and F6); a "Continue" toggle (default on after an Analyze screen, "New problem"
  clears) feeds `priorAskId` + pending refs into the next Analyze screen.
- Persist `imageRefs` on the `ask` event and on the interrupted/outcome rows (F5); thread bubble
  renders them as a small strip.
- Docs in the same PR (`CLAUDE.md` rule): `desktop/flow/panel.mdx` (Screenshots table and source
  policy), `live-session.mdx` (Capture button meaning), the vision roadmap status banner, and an
  ADR amending the "one image per Ask" rule (new decision = new ADR).
  Verification needed after the MVP: provider usage (`inputTokens`) for 1, 2, 3 chained captures
  on each cloud provider, to replace the estimates above.

---

## 4. Verified OK

- Per-session screenshots folder, relative `imageRef`, collision-resistant name (random token):
  `D/main/thread/screenshot-store.ts:48-62`; path traversal and non-relative refs rejected:
  `:82-91` and `OC/screenshot-ref.ts:51-58`.
- Image bytes never enter the event log; only the relative ref: `thread.ipc.ts:104-108`.
- The image reaches the provider as real bytes, not prose naming a file, for all three cloud
  providers (see Section 1 citations) and as `image_url` data URL for llama
  (`local-provider.ts:246-248`).
- A text-only local model refuses the image instead of silently answering without it:
  `local-provider.ts:62-65, 221-233`.
- Explain refuses when its screenshot is missing, instead of replaying text only:
  `ask-session.ts:669-676`.
- `analyze-screen` without an image is rejected at validation and policy; `assist-me` and
  `explain` with an image are rejected: `ask.ipc.ts:216-219`, `ask-session.ts:198-201`.
- Double capture from a held chord is prevented: `ask-panel.tsx:137, 196-197`; a newer `ask()`
  supersedes and cancels an older in-flight run: `D/renderer/src/features/ask/use-ask.ts:236-239`.
- The ask cutoff concerns audio only and is skipped for screen Asks, so a pending-speech dialog
  cannot block a screen Ask: `source-policy.ts:44`, `ask-cutoff.ipc.ts:104-124`.
- Partial text is kept when a run is cut off after text was shown: `ask-session.ts:492-498`.
- The capture flash follows main's broadcast, so shortcut captures also flash:
  `D/renderer/src/features/widget/use-capture-flash.ts:19`.
- The display for captures follows the rail's pick, not only Settings:
  `session-display.ts:34-39`, `index.ts:494-496`.

---

## 5. Open questions for the reviewer

1. In the interview scenario, does the owner want the spoken transcript included with screen
   Asks (F3)? It changes the privacy table in the vision roadmap (a screen Ask currently sends no
   conversation).
2. Is the rail "Capture" meant to be a thread record only? If the owner expects it to feed the next
   Ask, F1 is a bug in naming and wiring, not a product gap.
3. How many captures does a realistic challenge need (2? 6?) and how many Asks per challenge
   (3? 10?)? This decides whether image re-sending (A/D) is acceptable cost or Option B is
   required.
4. Is the target ever the local model for screens? Only Option B makes that possible; today it is
   refused (F5).
5. Naming collision to settle before UI work: "thread" already means the live session log and, in
   ADR-0042/0048/0050, a meeting thread. The "information thread" in this scenario is neither;
   the proposed "working set"/"problem" needs its own word.
6. Token numbers are estimates from external provider rules; the app logs real usage per Ask
   (`ask-session.ts:469-481`). Run one real 3-capture session on each provider (not done here:
   the app was not run) to confirm the estimates.
7. Should captures be re-encoded (JPEG/WebP) for the provider request while the PNG stays as the
   human-readable record? It cuts bytes 3 to 5x but could blur small code text; needs a legibility
   check on a real code screenshot.
