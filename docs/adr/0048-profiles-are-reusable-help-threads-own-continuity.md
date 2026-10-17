# ADR 0048 — Profiles are reusable help; threads own continuity

- **Status:** accepted product direction; partly implemented on `feat/meeting-threads` (threads, session membership, hand-kept thread memory, launch with a thread — see [ADR-0050](0050-meeting-thread-storage-and-membership.md) and the 2026-10-16 amendment below). Not verified live.
- **Amended by:** [ADR-0050](0050-meeting-thread-storage-and-membership.md) (storage and membership schema).
- **Date:** 2026-10-16
- **Supersedes:** ADR-0043's minimal-style model and ADR-0044's migration mapping. Partially supersedes ADR-0042's ownership/launch model and ADR-0045's ambiguous carried-item writer definition; their compatible memory, provenance and notes principles remain.
- **Spec:** [Profiles, threads, and frictionless session launch](../specs/2026-10-16-profiles-threads-and-session-launch.md).

## Context

The existing profile stores both reusable helper material and conversation history. The proposed thread design separates memory but reduces a helper to a single instructions file. The owner clarified that a profile is the help selected for a situation: engineer, salesperson, 1:1 support or presentation support. It needs reusable material and checklist templates now, while a thread links successive calls in a logical story. The supplied UI also exposes an optional profile-to-thread connection and ungrouped quick calls.

Requiring organization before a first call adds friction. Treating a profile as a thread merges unrelated customers or candidates. Treating every note or checked agenda item as a durable fact confuses a person's hypothesis or discussion with an agreement.

## Decision

1. A profile owns reusable help instructions, references and checklist templates. A thread owns subject-specific context, session membership and reviewed memory. A session records one profile and zero or one thread.
2. Threads may contain sessions with different profiles; profiles may serve different threads. Default links are optional launch shortcuts, not membership rules. An explicit thread launch takes precedence over a profile shortcut. Per-session selection changes do not silently alter defaults.
3. Quick call uses General help without a thread or prior thread memory. No profile/thread creation is required. Ungrouped is a valid permanent state, with a complete session record and explicit later assignment.
4. Assignment preserves historical date, profile and execution settings, and never silently regenerates or approves memory. Existing profile membership alone must not preselect calls into one thread during migration. The previous migration plan is blocked pending redesign; explicit preview, confirmation and crash-safe/idempotent application remain requirements.
5. Personal notes belong to the session and are exposed through both History and thread navigation from one source. Preparation transfers once at Start. Notes can inform the current call as the user's words but do not automatically become reusable references or reviewed facts.
6. Bringing an item, marking it addressed in a session, and resolving the thread commitment are distinct. Addressed queues a review suggestion; an explicitly labeled Resolve action is a human memory edit, with provenance and undo. Generated updates remain pending until reviewed.
7. A profile's execution preference cannot weaken a local-only restriction on the profile material, thread or session. The strongest applicable restriction wins, including future summaries and thread queries. Missing local capability refuses rather than falling back to cloud. Storage and processing location are disclosed separately.

## Alternatives rejected

- **Minimal styles with all material on threads:** simpler schema, but duplicates reusable helper knowledge and weakens the owner's requested profile concept.
- **One thread per profile:** minimal UI changes, but mixes unrelated clients/candidates and prevents changing help while continuing one subject.
- **Mandatory thread creation:** makes every session grouped but obstructs immediate use and forces meaningless groups.
- **Automatic matching or migration by profile:** convenient, but reusable help is not evidence of a shared story.
- **Every checkbox closes memory:** fewer clicks, but discussing “Send the proposal” is not sending it.
- **Confidentiality only on the thread:** simpler, but fails to protect sensitive reusable profile references and local-only quick calls.

## Consequences

- The old implementation plan must be revised before execution; this decision does not prescribe a new disk/IPC schema or claim a backend exists.
- UI defaults require an explicit precedence rule and a visible pre-start profile/thread/effective-processing summary.
- Migration must preserve existing records while allowing unrelated calls to remain ungrouped. Reassignment of already-threaded calls needs a separate dependency-aware design.
- Review remains a deliberate step, with direct resolution reserved for an explicit human action.
- The UI must distinguish references, session notes, proposals and confirmed decisions. Local storage cannot be presented as proof of local processing.

## Non-goals

Cloud sync, automatic assignment, project-wide/cross-thread memory, PDF ingestion, in-session profile switching, a new database, and shipping the prototype as production code.

## Reopen conditions and relationship to earlier records

- ADR-0043 explicitly reopens when a style needs data beyond instructions; reusable references and checklists meet that condition now.
- ADR-0042's listed reopen conditions concern project-wide memory, parser reliability and scale; none is claimed here. Its partial replacement follows the owner's corrected entity definition, while retaining thread-owned memory and local file storage.
- ADR-0044's listed conditions concern sync and transition duration; neither is claimed. Its input assumption (profile becomes one thread) is invalidated by the corrected profile definition, so a replacement migration is needed rather than a silent amendment to its mapping.
- ADR-0045's extraction/automation reopen conditions are not invoked. This decision resolves conflicting human-action semantics while retaining reviewed machine suggestions.
- Reopen this ADR if real usage requires profile changes within a running session, cross-thread memory, or moving memory-contributing sessions between threads. Design those lifecycles before exposing the controls.

## Amendment (2026-10-16): legacy profile history and calls without a thread

The owner settled two points the decision left implicit. Spec §10–§11.

1. **Legacy profile history.** An existing profile's `history.md` is kept read-only and shown as the profile's earlier history; it is never deleted, rewritten, copied into a thread, or used to assign calls. No prompt reads any profile's `history.md`, and no new summary is written to it: a new session's summary is stored with the session. Reads and writes change in the same release. **Rejected:** keep Ask reading it until calls are organised into threads — it keeps mixing unrelated subjects into every call with that profile, which is what decision 1 exists to stop.
2. **Calls without a thread.** Every new session records a profile, General by default; there is no "No profile" profile, and the reserved `quick-call` folder is a migration concern only. A session without a thread uses its profile's instructions and references but no memory, materials or summaries of any subject, and feeds none. **Rejected:** a per-profile fallback memory for unthreaded calls — it is the one-thread-per-profile alternative under another name.

## Amendment (2026-10-16): first implementation

The open schema question is answered by [ADR-0050](0050-meeting-thread-storage-and-membership.md): membership is `threadId` on each session's `session.json`; each thread is one JSON file under `meeting-threads/`; existing sessions read as "Not in a thread" with no rewrite. What exists on `feat/meeting-threads`: create and rename threads, assign / move / remove calls by hand, Continue thread, the Thread field on Home, a profile's default thread, a thread's open commitments (Resolve with Undo), decisions and proposals (Accept / Dismiss) written by a person, and the preparation draft moving into the next session at Start.

Not yet implemented, so decisions 3–7 are only partly in effect: the profile's legacy `history.md` is still appended to and still read by Ask (the amendment above requires both to stop together); Ask does not read thread memory; no proposals are generated from summaries; carrying a commitment into a session ("Bring to this call", "Addressed in this call") is not built; session notes do not exist, so the preparation lands on the session record rather than in notes; local-only restrictions on threads or sessions are not built. Moving a call that a thread's memory cites as a source is refused, per the reopen condition above.
