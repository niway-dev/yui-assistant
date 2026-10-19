# In-app model download — design

> **Status (checked 2026-10-16):** The downloader is real (`apps/desktop/src/main/transcription/model-download.ts`,
> `parakeet-download.ts`). The Whisper parts were removed by ADR-0025 (one transcription engine).
> Current description: `apps/documentation/src/content/docs/desktop/transcription-engines.mdx`, `apps/documentation/src/content/docs/desktop/setting-up-a-machine.mdx` and
> `apps/documentation/src/content/docs/desktop/flow/settings.mdx`.

> **Status: implemented** (proposed 2026-09-07, implemented 2026-09-07, in the pull request that
> carries this line). Phase 11's "download with SHA-256 verification and resumable transfers" —
> now ticked — and the transcription half of "two independent controls", whose reasoning half is
> still Plan 4. Does **not** touch the runtime binary, which is ADR-0012's Stage 2 and belongs to
> Phase 10.
>
> One thing this document got wrong, closed inside the same block rather than left for later: "The
> control" below lists the size, the disk state, the action and the "next session uses" line, and
> leaves **selection** implicit — so the control first shipped able to download a model nobody
> could choose, against a `TranscriptionService` whose model id was fixed at construction. The
> plan's deliverable named selection; this spec did not. See the [archived "Phase 11 — In-app
> model download" entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-11--in-app-model-download), for what was built, every gate with its numbers, and what is still unverified —
> above all that no download has yet run against Hugging Face from this machine.

## Why this exists

Local transcription works, and nobody but the person who built it can install it. The model
arrives by running `apps/desktop/scripts/setup-local-runtimes.sh` from a terminal. The app
knows the file is missing and says so honestly, and then hands over a shell command.

This makes the app fetch its own model weights, verify them, and show what it has.

## What this is not

**The `whisper-server` binary stays out of scope.** ADR-0012 splits the two deliberately:
model weights are public artifacts on someone else's host and need only a URL and a checksum,
while an executable this app runs needs its own release channel, code signing under the app's
identity, notarisation, and an entitlement review. The ADR puts that in Stage 2, before the
first external binary, and says in as many words that "runtime executables have their own
distribution and verification; downloading model weights does not install a working engine by
itself."

So after this change the app downloads its model and still needs the script for the binary.
That is a smaller gap than today's, and it is the gap ADR-0012 planned for.

Also out of scope: the guided setup form that asks two questions and recommends a model
(Plan 3, `2026-09-04-guided-transcription-setup-roadmap.md`), the reasoning model's own
control (Plan 4), and the release channel (Stage 2).

## The catalog

A curated compatibility list, not a directory listing. Hugging Face is one artifact host, and
the app pins a revision rather than following a branch.

Each entry carries what the roadmap's catalog contract requires: a stable identifier, the
languages it supports, the runtime it is compatible with, the pinned source revision and
filename, the exact byte size, the integrity checksum, and its licence. Benchmark provenance
is a field with no value yet — see "What the interface may not claim".

The initial catalog is the two entries the roadmap names, which the setup script already
pins:

| Id               | File                      | Size    | Languages    |
| ---------------- | ------------------------- | ------- | ------------ |
| `small.en`       | `ggml-small.en.bin`       | 466 MiB | English only |
| `large-v3-turbo` | `ggml-large-v3-turbo.bin` | 1.5 GiB | Multilingual |

`medium.en` is deliberately not a third entry. The roadmap adds it only if a benchmark earns
it a distinct user-facing recommendation.

**One source of truth.** The catalog is a JSON file in the repository. TypeScript imports it;
the setup script reads the same file rather than keeping a second table. Today the script's
`model_sha256()` and the app's knowledge of what exists are two lists that agree by luck,
and a checksum that drifts between them is a download that fails with no explanation.

A catalog revision is stored alongside the person's chosen model, so a later change to the
catalog can be reviewed rather than silently applied. **A catalog update never downloads or
substitutes anything on its own.**

## The download

Main owns it. One download at a time, because two 1.5 GiB transfers help nobody.

- **Resumable.** A partial file is kept as `<name>.partial` and continued with a range
  request. This already works in the script (`curl -C -`) and the same guarantee has to
  survive the move into the app: an interrupted 1.6 GiB download resumes rather than
  restarting, which is Phase 11's own exit criterion.
- **Verified before it counts.** The `.partial` file is hashed when the transfer completes
  and renamed onto the real path only if the digest matches the catalog. A mismatch deletes
  the partial and reports a checksum failure — never a half-written model that fails later as
  a confusing runtime error.
- **Cancellable**, leaving the `.partial` in place so cancelling is not the same as
  discarding.
- **Where files land does not change**: `<userData>/models/whisper/ggml-<id>.bin`, the layout
  `runtime-locator.ts` already resolves, so nothing else has to learn a new path.

Progress is reported as bytes received against the catalog's exact byte size — a real
fraction of a known total, not a spinner pretending to be one.

## The control

In Settings, beside the transcription mode that already lives there. For each catalog entry:
its name, its download size, whether it is on disk, and the action that applies — download,
cancel, or delete.

One line above them states what the next session will use, and it is the whole point of the
control: a person who changed the setting mid-session should be able to read, without
guessing, that the change applies to the next one. A session already running keeps the model
it started with.

**Deleting** a model that is on disk is offered, because these are 1.5 GiB files and an app
that can only ever accumulate them is an app that fills a disk. Deleting the model the next
session would use is allowed and says so.

## What happens when the model is missing

Unchanged from what ships today, deliberately: the session still starts, capture still runs,
and the transcription status says the engine cannot start. The spec row that decided this
("Runtime missing when Start is pressed → the session opens as today") is still right — a
session that records audio and takes screenshots is worth more than a refusal.

What changes is the instruction. Today the status prints a shell command. It points at the
Settings control instead, and prints the shell command only for the part that still needs
it — the binary.

## Downloading while a session runs

Not offered. The control is disabled during a session, saying why.

A 1.5 GiB transfer competes with the call for the same network, and the person is on a call:
that is exactly when they should not be watching a progress bar. The rule is easy to explain
and easy to reverse if it turns out to be wrong.

## What the interface may not claim

The roadmap gates the _recommendation_ — which model to suggest — on a benchmark that has not
been run. This change makes no recommendation, so it is not blocked by that. But it must not
imply one either.

The interface may state **download size**, which is a fact from the catalog, and **what is on
disk**, which is a fact about the filesystem. It may not describe one model as more accurate,
better, or recommended, and it may not order the list in a way that implies it. When the
benchmark exists, Plan 3 adds the recommendation and the words that go with it.

## Testing

- The catalog is valid: every entry has every required field, the ids match the file names,
  and the sizes are positive. A pure test over the JSON.
- **The script and the app agree**, because that is the failure this design exists to
  prevent: a test reads the same catalog the script reads and asserts the script has no
  second table of its own.
- The downloader, against a local HTTP server rather than Hugging Face: a clean download that
  verifies; an interrupted one that resumes from the byte it reached rather than from zero; a
  corrupted body that is rejected by checksum and leaves no file at the real path; a
  cancellation that leaves the partial.
- The control: each state renders its own action, the "next session uses" line follows the
  selection, and everything is disabled with a reason while a session is running.
- No e2e suite downloads 1.5 GiB. The end-to-end proof that a downloaded model runs is the
  existing replay suite, which already uses a real model on disk.

## Migration

A person who already ran the script has the model at the path this design expects, so the app
finds it already downloaded and offers nothing. Nobody re-downloads what they have.
