# Handoff: CI minutes cut (resume on another machine)

**Branch** `main` · **Head** `522b17d` (Merge #68) · **Generated** 2026-09-24
**Check** `bun run verify` exited 0 and `bun run test` exited 0 on `ci/cut-actions-minutes`
(desktop: 1159 passed, 2 skipped). The first CI runs after the merge are green: PR Validation
`36073318160` and Desktop CI on `main` `36073492024`.

## Intent

The owner's request, verbatim, from the prompt they pasted:

> Audit and cut this repo's GitHub Actions cost, following the hub:
> monorepos/ci-runner-cost.md, conventions/ci-cd-pipeline-strategy.md,
> desktop/native-dependencies.md … Write the audit … Implement (after I approve the cuts) …
> Never merge; I merge.

After the audit, the owner added: "aplica todo lo que el playbook dice. solo tenemos una app
desktop no es posible que esta app gaste mas que kaipu que tiene 4 apps". In other words, apply the
whole playbook, because one desktop app should not out-spend Kaipu Record's four apps. Then: "como
aseguramos eso?", meaning an existing clone must switch to the new hooks without anyone having to
remember a manual step.

**What this is for:** the account hit its Actions quota on 2026-09-19. The quota is per account, so
this repository was starving the others on it.

**Delivered beyond the literal ask:**

- `prepare: lefthook install --reset-hooks-path`, so old husky clones switch over unaided. This came
  from the owner's follow-up question.
- A `commit-msg` Conventional Commits hook. It is part of the hub's hook contract.
- `doctor:electron`.

## State: done

Everything is merged to `main`:

| PR      | What it did                                                                                         |
| ------- | --------------------------------------------------------------------------------------------------- |
| #67     | `docs/backlog/ci-minutes-audit.md`: the measured audit, the ordered cuts, and the decisions.        |
| #68     | The implementation, recorded as `docs/adr/0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md`.     |
| this PR | This handoff. It also marks the audit and ADR-0020 as merged and adds the measured "after" numbers. |

What is in effect on `main` now:

- **`bun run verify`** = lint + `oxfmt --check .` + `turbo run build --filter='@invisible-assistant/*'`
  - `turbo run check-types`. It runs no tests.
- **`pr-validation.yml`** runs `bun run verify` only.
- **lefthook** (`lefthook.yml`) replaces husky and lint-staged:
  - `pre-commit` formats and lints staged files;
  - `commit-msg` enforces Conventional Commits;
  - `pre-push` runs `verify`, then `bun run test:affected` (`turbo run test --filter='...[origin/main]'`).
- **`ci-desktop.yml`** runs on `push: main`, `desktop-v*` tags and `workflow_dispatch`. It is one
  `ubuntu-latest` job (test, `playwright install-deps` and `xvfb`, then build and the E2E smoke).
  Its `paths` cover `apps/desktop`, the `i18n`, `overlay-core` and `tokens` packages, `bun.lock`,
  and the workflow file itself.
- **No `postinstall`.** `bun run --cwd apps/desktop setup:electron` (`install-electron`, idempotent)
  fetches the Electron binary. The `dev`, `start` and `test:e2e*` scripts call it themselves.
  `doctor:electron` (also printed by `doctor:local`) reports MISSING or STALE.

**Measured after the change:** a PR push costs 2 units (97 s). A desktop merge to `main` costs
4 units (191 s). Before, a desktop PR push cost about 20.2 units. The monthly projection is about
330 units, down from about 1,290, against a quota of 2,000.

## Resume on the new machine

1. **Get the new setup.**

   ```bash
   git switch main && git pull
   bun install                                  # `prepare` resets any husky core.hooksPath and installs lefthook
   ls .git/hooks | grep -v sample               # expect: commit-msg pre-commit pre-push
   git config core.hooksPath                    # expect: no output
   bun run --cwd apps/desktop setup:electron    # the Electron binary; bun install no longer downloads it
   bun run --cwd apps/desktop doctor:electron   # expect: OK: Electron 44.1.1 binary — …
   bun run verify; echo $?                      # expect: 0
   ```

   **Broken if** `bun install` fails with "core.hooksPath is set locally". That means `prepare` did
   not run with `--reset-hooks-path`, so check the root `package.json`.

2. **GitHub account.** The remote is `github-csdev`, so use `csdev19` (`~/GITHUB_ACCOUNTS.md`). On
   the old machine another session kept switching the active `gh` account to
   `cristian-sotomayor-pento`. The robust form is per command:
   `GH_TOKEN=$(gh auth token --hostname github.com --user csdev19) gh …`.

3. **Pending work.** None of it blocks anything; it is in order of value.
   1. **Re-measure in 1–2 weeks** (around 2026-10-08) with the "Reproduce" commands at the end of
      `docs/backlog/ci-minutes-audit.md`. Compare against the "Measured after the change" table.
      Note that `/actions/runs/{id}/timing` returns 0 billable on this account, so compute from job
      durations, rounded up per job, times the multiplier. Also check Settings → Billing, the
      spending limit, and the 90%/100% usage notifications; the API cannot show those.
   2. **Watch the Ubuntu 26 migration on 2026-10-19.** `ubuntu-latest` changes then. The Desktop
      CI steps most likely to break are `sudo apt-get install -y xvfb` and
      `bunx playwright install-deps chromium`. Fix those steps rather than pinning
      (ADR-0020, alternatives rejected).
   3. **Optional:** require `Validate PR` as a status check on `main`. `main` has no protection and
      no rulesets today. This is a repository setting and was deliberately not changed.
   4. **Optional (C6, not done):** a macOS launch smoke in `release-desktop.yml`. CI no longer
      launches the app on macOS at all.
   5. **Old machine only:** the worktree `invisible-assistant-app-switcher-presence` (branch
      `feat/app-switcher-presence`) shares git config, and its branch predates `lefthook.yml`. Its
      pushes are ungated until it rebases onto `main`.

## Decisions

| Decision                                             | Alternative rejected                                         | Owner                  | Status                                           |
| ---------------------------------------------------- | ------------------------------------------------------------ | ---------------------- | ------------------------------------------------ |
| Apply the whole playbook, C5 (`push: main`) included | Keep Desktop CI on PRs (about 7 units per push)              | user                   | settled                                          |
| lefthook                                             | Keep husky                                                   | user                   | settled                                          |
| E2E smoke on `ubuntu-latest`                         | macOS (10.3×). `app.spec.ts` has no platform gate            | agent                  | settled by the merge                             |
| Stay on `ubuntu-latest`                              | Pin `ubuntu-24.04`                                           | agent                  | open, see step 3.2                               |
| Drop `install-app-deps`, no `rebuild:native` script  | The full stamp pattern. There is no native module (ADR-0001) | agent                  | settled; reopens if a native dependency is added |
| C6 (macOS release smoke) not done                    | Add it                                                       | agent (playbook scope) | open                                             |

Reverse conditions are in ADR-0020 ("What would reopen this") and in the `ci-desktop.yml` header.

## Evidence and gaps

**Verified:**

- Fresh worktree, with no `web-ui/dist` and no Electron binary: `verify` exited 0, the tests exited
  0, and `CI=1 bun run test:e2e` exited 0 after downloading Electron.
- Pre-push blocks an intentional type error (`TS2322`, push exit 1).
- A husky-era clone that ran `bun install` on the new commit ended with exit 0, `core.hooksPath`
  unset, and all three hooks installed.
- The first post-merge CI runs are green, with the timings above.

**Not verified:**

- The monthly projection is volume × measured per-run cost. It has not been observed on the bill.
- The Ubuntu 26 behaviour.
- `release-desktop.yml` has never run, because there are no signing secrets. Packaging does not use
  `node_modules/electron/dist` (`electronDist` is unset). That was read from the config, not run.

## Surfaced, not caused

None of these is in scope here.

- Open PRs #51, #47, #45 and #38 carry old checks. #51 shows red "Core build" / "Structural"
  checks from the deleted Customizer workflow, which are stale. Their next push runs the new
  pipeline.
- `port-watcher/lefthook.yml` links `general-knowledge/monorepos/git-hooks-lefthook-playbook.md`,
  which does not exist in the hub.
- The old machine's `general-knowledge` checkout was 11 commits behind `origin/main`. Two of the
  three playbook docs existed only on origin. Pull the hub before reading it.

## Reference material

- `docs/backlog/ci-minutes-audit.md`: the numbers, findings F1–F7, and cuts C1–C7.
- `docs/adr/0020-ci-tiers-verify-on-pr-desktop-suite-on-main.md`: the decision and its reverse
  conditions.
- The hub docs:
  [ci-runner-cost](https://github.com/csdev19/general-knowledge/blob/main/monorepos/ci-runner-cost.md),
  [ci-cd-pipeline-strategy](https://github.com/csdev19/general-knowledge/blob/main/conventions/ci-cd-pipeline-strategy.md),
  [native-dependencies](https://github.com/csdev19/general-knowledge/blob/main/desktop/native-dependencies.md).

## Prompt to resume

```
Read docs/handoffs/2026-09-24-ci-minutes-cut.md in this repo. Run "Resume on the new machine"
step 1 and report each command's result. Then tell me which pending items in step 3 are due today
(the date decides the re-measure and the Ubuntu 26 watch) and propose the next one. Do not change
decisions marked owner=user.
```
