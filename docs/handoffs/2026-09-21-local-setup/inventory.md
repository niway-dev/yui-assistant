# Artifact and working-tree inventory

## Repository snapshot

Branch `main`, upstream `origin/main`, HEAD `fdd7217`. No commit/push/PR was made.
The following **25 tracked modifications and 7 untracked additions** existed before
the handoff documents were added. They were created during this session from an
initially clean tree; check the live diff before any later edit because another
session may have added work after this snapshot.

### Modified tracked files

All paths are relative to the repository root.

| File                                                                              | Session change                                                          |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `package.json`                                                                    | Root setup/doctor command entrypoints                                   |
| `apps/desktop/package.json`                                                       | Setup/doctor and local Electron E2E commands                            |
| `apps/desktop/README.md`                                                          | Local setup, first use, operational limitations                         |
| `apps/desktop/scripts/setup-local-runtimes.sh`                                    | Whisper build/install hardening and rebuild option                      |
| `apps/desktop/src/main/index.ts`                                                  | Register local runtime port; model-aware availability; coordinated quit |
| `apps/desktop/src/main/ai/ask-deadlines.ts`                                       | 90-second local first-chunk constant                                    |
| `apps/desktop/src/main/ai/ask-session.ts`                                         | Pass resolved reasoning mode for Ask/Explain deadlines                  |
| `apps/desktop/src/main/ai/provider-stream.ts`                                     | Select local/cloud first-chunk budgets                                  |
| `apps/desktop/src/main/ai/provider-stream.test.ts`                                | Local/cloud first-chunk and total-budget regressions                    |
| `apps/desktop/src/main/ai/reasoning-provider.ts`                                  | Managed local port seam; actionable missing-runtime message             |
| `apps/desktop/src/main/ai/reasoning-provider.test.ts`                             | Managed confidential routing and updated availability expectations      |
| `apps/desktop/src/main/ai/recap-session.ts`                                       | Pass resolved reasoning mode for Recap deadlines                        |
| `apps/desktop/src/main/ipc/llm-models.ipc.ts`                                     | Correct outdated explanatory comments; IPC shape unchanged              |
| `apps/desktop/src/main/reasoning/llama-process.ts`                                | Cancellation before/during readiness polling                            |
| `apps/desktop/src/main/reasoning/llama-process.test.ts`                           | Child loading cancellation and reaping test                             |
| `apps/desktop/src/main/transcription/runtime-locator.ts`                          | Pin llama layout to upstream b10865; correct comments                   |
| `apps/desktop/src/shared/models/catalog.ts`                                       | Optional pinned model source metadata                                   |
| `apps/desktop/src/shared/models/llm-catalog.json`                                 | Revision 2; measured Phi entry and pinned source                        |
| `apps/desktop/src/shared/models/llm-catalog.ts`                                   | Validate source repository and commit shape                             |
| `apps/desktop/src/renderer/src/features/settings/language-model-section.tsx`      | Correct outdated comments                                               |
| `apps/desktop/src/renderer/src/features/settings/language-model-section.test.tsx` | Verified Phi/unverified Llama UI expectations and setup hint            |
| `packages/i18n/messages/en.json`                                                  | Developer setup instruction for language models                         |
| `packages/i18n/messages/es.json`                                                  | Spanish equivalent of the setup instruction                             |
| `docs/provenance-ledger.md`                                                       | llama.cpp and measured Phi artifact origins                             |

The session also appended a local setup entry to the progress log (removed 2026-10-20; [last
version of the entry](https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#usable-local-setup--whisper-and-phi-35-reasoning)).

### New, untracked files

| File                                                      | Purpose                                                          |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| `apps/desktop/scripts/local-setup.ts`                     | Setup orchestration, hashing, installation lock, doctor          |
| `apps/desktop/scripts/setup-local-llama.sh`               | Pinned standalone llama.cpp build                                |
| `apps/desktop/scripts/smoke-local.ts`                     | Real transcription and local inference with isolated PID records |
| `apps/desktop/src/main/reasoning/local-reasoning.ts`      | Request-owned child, serial queue and shutdown                   |
| `apps/desktop/src/main/reasoning/local-reasoning.test.ts` | Queue/cancel/early-return/shutdown/retry tests                   |
| `apps/desktop/e2e/local-reasoning.spec.ts`                | Real confidential Ask through built Electron without a cloud key |
| `docs/adr/0014-request-owned-local-reasoning.md`          | Record of agent-introduced implementation decisions              |

The `docs/handoffs/2026-09-21-local-setup/` files are subsequent documentation-only
additions and are not part of the 32-file implementation inventory above.

## Installed files outside Git

Actual root on this machine:
`/Users/cristiansotomayor-m5-pro/Library/Application Support/desktop`.
This is the development app data root, not an assurance about a packaged app's root.

| Relative path under that root                   | Artifact                            |
| ----------------------------------------------- | ----------------------------------- |
| `runtimes/whisper-server/v1.9.2/whisper-server` | Locally built Whisper server        |
| `models/whisper/ggml-large-v3-turbo.bin`        | Multilingual transcription weights  |
| `runtimes/llama-server/b10865/llama-server`     | Locally built language-model server |
| `models/llm/Phi-3.5-mini-instruct-Q4_K_M.gguf`  | Local text-reasoning weights        |

### Whisper provenance

- Upstream: `ggml-org/whisper.cpp`, tag `v1.9.2`.
- Clone reported commit `306c88f4d1286aec1bf96e544632897886af5501`.
- Model source: `ggerganov/whisper.cpp`, revision
  `5359861c739e955e79d9a303bcbc70fb988958b1`.
- Model size: **1,624,555,275 bytes**.
- SHA-256: `1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69`.
- Source metadata remains in `whisper-catalog.json`; that catalog was not modified.
- `small.en` remains an available catalog/setup option but was not installed here.

### llama.cpp and Phi provenance

- Upstream runtime: `ggml-org/llama.cpp`, tag `b10865`, commit
  `d4389a4dd920d24c9592f1dc3badbd69be23bd09`.
- The shallow build reports `0.4.0-dev (build 1, commit d4389a4)`. The shallow
  history's build count is not the upstream tag number; check the commit and tag.
- Model source: `bartowski/Phi-3.5-mini-instruct-GGUF`, revision
  `6d70da17e749a471ccb62ade694486011a75cda3`.
- Filename: `Phi-3.5-mini-instruct-Q4_K_M.gguf`.
- Measured size: **2,393,232,672 bytes**.
- Measured SHA-256: `e4165e3a71af97f1b4820da61079826d8752a2088e313af0c7d346796c38eff5`.
- Both measurements matched Hugging Face's linked metadata. The local full-file
  measurement, not the header alone, preceded `verified: true`.
- Licenses are MIT for these engines and selected weights. See the provenance ledger.

Both final binaries were inspected with `otool -L`: only macOS system libraries
and frameworks remained. They are local development builds, not signed/notarized
release-channel artifacts. Their executable hashes were not pinned in a runtime
release catalog, because that consumer/producer mechanism is still unimplemented.

## Other local side effects

- `apps/desktop/out/` was rebuilt for Electron E2E. It is generated output, not a
  newly committed runtime installer. Playwright also generated ignored test output.
- Temporary clone/build trees were created by the shell scripts and removed by
  their exit traps. Smoke/E2E profiles used temporary PID records, then were removed.
- The setup lock is `<userData>/.local-setup.lock`; successful runs removed it.
- The Homebrew installation was not upgraded or replaced. Final runtime binaries
  were compiled separately; no Ollama daemon/service was installed.
- No Gemini key, stored reasoning preference, live profile or real session was
  intentionally edited. Tests used isolated profiles/sessions and synthetic audio.
- A downloaded scratch copy of the Phi GGUF and build/check logs were left under
  `/var/folders/jq/y5f4c4617k9g7mvrnk2tdrpr0000gn/T/opencode`.
  The scratch GGUF occupies about 2.4 GB in addition to the installed copy.

## Transient evidence locations

These are optional forensic references, not durable dependencies of the handoff.
The operating system may remove temporary files; the important results are recorded
in [verdicts.md](verdicts.md).

Under the temporary `opencode` directory above:

| Name                                | Meaning                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `Phi-3.5-mini-instruct-Q4_K_M.gguf` | Full downloaded scratch model used with `--llm-file`                     |
| `local-setup.log`                   | First setup; Whisper completed, llama UI provisioning/build failed       |
| `local-setup-retry.log`             | Successful build after disabling UI provisioning; before OpenSSL cleanup |
| `local-setup-final.log`             | Successful final rebuild with UI and OpenSSL disabled                    |
| `local-verify.log`                  | Successful intermediate repository gate, 1054 passing desktop tests      |
| `local-verify-final.log`            | Final repository gate, 1057 passing desktop tests                        |

An earlier failing gate was captured by the harness at
`~/.local/share/opencode/tool-output/tool_0b00f7f7c001KHzAqxmcbV7L1F`.
Electron E2E and final smoke success were observed in terminal output; their
summary is preserved here rather than relying on an overwritten Playwright report.
