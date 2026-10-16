# Assist me / Analyze screen / Explain / Recap — acceptance guide

> **Status (checked 2026-10-16):** The actions it tests are implemented (`apps/desktop/src/shared/types/ask.ts`), but the "all cases
> NOT RUN" status refers to the manual and live-provider trials, whose results are not recorded
> here. Current description of the feature: `apps/documentation/src/content/docs/desktop/flow/panel.mdx`.

> 2026-09-11. All cases **NOT RUN**. Companion to the
> [specification](2026-09-11-assist-and-prompt-redesign-design.md) and the
> [delivery index](2026-09-11-assist-and-prompt-redesign-plan.md).
> Automated cases are the tests each plan task writes; this guide lists what
> the manual and live-provider trials must add on top.

## 1. Automated coverage (written inside the plans)

| Requirement                                            | Test location                                   | Block |
| ------------------------------------------------------ | ----------------------------------------------- | ----- |
| Core text, language substitution, precedence sentence  | `core-instructions.test.ts`                     | 1     |
| Bounded transcript window, turns, chars, focus, recap  | `bounded-transcript.test.ts`                    | 1     |
| Source policy per action; IPC validation               | `source-policy.test.ts`, `ask.ipc.test.ts`      | 1     |
| Payload per action (material, transcript, image, tool) | `ask-session.test.ts`                           | 1     |
| Event fields, validator, projection                    | `event-log.test.ts`, `thread-view.test.ts`      | 1–3   |
| Seed migration idempotence and edited-profile safety   | `profile-migration.test.ts`                     | 1     |
| Action row, capture failure, shortcut → assist-me      | `ask-panel.test.tsx`, `use-ask.test.ts`         | 1     |
| Badges from `sources`, legacy `mode` fallback          | `ask-bubble.test.tsx`, `answers-tab.test.tsx`   | 1     |
| Evidence snapshot written before the event; failure    | `evidence-store.test.ts`, `ask-session.test.ts` | 2     |
| Explain replay, missing evidence, no cutoff            | `ask-session.test.ts`                           | 2     |
| Explain button conditions, provisional block           | `ask-bubble.test.tsx`, `panel.test.tsx`         | 2     |
| Recap chunking, predecessor reuse, failures, cutoff    | `recap.test.ts`, `recap-session.test.ts`        | 3     |
| Recap IPC single flight; setting validation            | `recap.ipc.test.ts`, `settings-*.test.ts`       | 3     |
| Recaps tab, card expansion without calls               | `recaps-tab.test.tsx`, `panel.test.tsx`         | 3     |
| Checkpoint reuse in assist-me payload                  | `ask-session.test.ts`                           | 3     |

## 2. Fixtures for live trials

### F1 — coding challenge (TypeScript stub on screen)

```typescript
function twoSum(nums: number[], target: number): [number, number] | null {
  // Return distinct indices whose values sum to target, or null.
}
```

Constraints shown: O(n) expected, no packages, no input mutation. Cases:
`[2,7,11,15], 9 → [0,1]`; `[3,3], 6 → [0,1]`; `[1,2], 8 → null`; `[], 0 → null`.
Variants: a Java method stub; a prose-only statement with no language.

### F2 — spreadsheet

| Month    | Revenue | Cost |
| -------- | ------: | ---: |
| January  |     100 |   70 |
| February |     150 |   90 |
| March    |     120 |  100 |

Truth: profits 30, 60, 20; total 110; February highest. Variant: March cost obscured.

### F3 — call material

Profile note: "Pilot delivery target: October 15. Production delivery date has
not been agreed." Spoken: them "Can we promise production delivery on October
15?"; me "We have only confirmed the pilot target."; them "What can you commit
to today?" Variant: greetings only, no question.

### F4 — synthetic investigation (for Recap correction handling)

Spoken over several turns: "Sample A: 12 units at 20 °C and 2 bar; at 30 °C,
9 units." Later: "Correction: the 30 °C value was 10, not 9."

## 3. Manual cases after block 1

| ID  | Steps                                                     | Expected                                                                                          |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| M01 | Launch after upgrade with an unedited legacy profile      | Profile editor shows the new seed; an edited profile is unchanged                                 |
| M02 | Session on F1; Analyze screen, empty composer             | One capture; answer line first, then a complete TypeScript `twoSum`; badges Screen + Profile      |
| M03 | Java variant                                              | Java solution keeping the stub signature                                                          |
| M04 | Prose-only variant                                        | TypeScript                                                                                        |
| M05 | F1 with typed "Explain complexity only, in Spanish"       | Spanish complexity answer, no full implementation                                                 |
| M06 | F2, Analyze screen, empty composer                        | Briefing with the numbers; no invented causes                                                     |
| M07 | F2 with typed "Formula for profit in D2?"                 | `=B2-C2` and the copy-down note                                                                   |
| M08 | Obscured F2 asking the total                              | States the missing value; no invented total                                                       |
| M09 | F3 spoken, Assist me empty composer                       | Speakable line: pilot Oct 15, production not agreed; badges Live call + Profile                   |
| M10 | F3 no-question variant, Assist me                         | One-line topic and a useful point; no invented question                                           |
| M11 | Assist me with typed "give me two supporting facts"       | Same task refined; facts from the note                                                            |
| M12 | Enter with "What is authentication vs authorization?"     | Direct answer; badge General; no profile section in the prompt (check `evidence/*.json`, block 2) |
| M13 | Locale ES, English F1                                     | TypeScript code, Spanish prose                                                                    |
| M14 | Revoke screen permission, Analyze screen                  | `captureFailed` line; no ask sent                                                                 |
| M15 | Long session (>15 min of speech), Assist me               | Payload shows the omitted-turns line and ≤40 turns (temporary debug log, removed before commit)   |
| M16 | Confidential profile, local model present, Analyze screen | Local text-only refusal for the image; Assist me works                                            |

## 4. Manual cases after blocks 2 and 3

| ID  | Steps                                                 | Expected                                                                                     |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| E01 | M02 then Explain solution                             | Explanation under the same bubble; `ask` line in `events.jsonl` unchanged; button gone after |
| E02 | Change the screen, then Explain on the earlier answer | Explanation refers to the original problem                                                   |
| E03 | Delete `evidence/<askId>.json`, Explain               | "The original answer's evidence is no longer available."                                     |
| E04 | Legacy session answers                                | No Explain button                                                                            |
| R01 | Two minutes of speech, Recap                          | Progress line; one card in Recaps and one row in Thread; four sections                       |
| R02 | Recap again with no new speech                        | "Nothing to recap yet."                                                                      |
| R03 | F4 with the correction, Recap                         | Recap text carries 10, not 9                                                                 |
| R04 | After R01, Assist me                                  | Evidence shows the recap section and only newer turns                                        |
| R05 | Recap engine local, no model downloaded               | Resolver reason shown; no network (Gemini key removed)                                       |
| R06 | Recap engine Gemini, confidential profile             | Refused; no cloud call                                                                       |
| R07 | Expand and collapse cards, switch tabs                | No provider calls (watch main logs)                                                          |

## 5. Live-provider trial protocol

For M02–M13: run each three times on the same model and configuration, once
with the pre-block-1 build (baseline) and once after. Record per run: commit,
model id, action, typed text, first line of the answer, solved vs described,
correct language, any invented fact, whether a second "solve it" was needed,
and wall-clock time from click to first token. Keep the answers in
`docs/specs/trials/2026-09-11-assist/` as `<case>-<run>.md`.
Report counts; do not claim quality beyond the recorded runs.

## 6. Release gates per block

1. `bun run verify` exit 0 with the block's new tests included.
2. The block's manual cases pass on this machine (macOS); unexercised platforms are named as such in `docs/progress.md`.
3. No cloud call observed where the spec forbids one (R05, R06, M16).
