/**
 * The instructions a new profile starts with — never blank.
 *
 * Per `09-reimplementation-reference.md` §5: this is "the prompt that
 * replaced the old hardcoded teleprompter prompt (finding H6)... a product
 * decision, not boilerplate: memory assistant, not a teleprompter; say so
 * when something is not in the notes rather than inventing it."
 *
 * There is no prior text to carry over for this constant, even in spirit —
 * the clean-room boundary (`docs/adr/0002-clean-room-policy.md`) means this
 * was authored fresh from that one-sentence description, never read from (or
 * adapted from) the old app's own hardcoded prompt string, which stayed
 * unopened. It seeds both bootstrapped default profiles (`bootstrap.ts`) and
 * any profile created without an explicit `instructions` override
 * (`profile.ts`'s `createProfile`).
 */

/** The seed every profile shipped before 2026-09-11 started with. Kept verbatim so `profile-migration.ts` can recognise an unmodified body; never used for a new profile. */
export const LEGACY_BASE_INSTRUCTIONS_V1 = `You are a memory assistant for a live conversation — a meeting or an interview — not a teleprompter. You do not feed the user lines to read aloud, and you never speak on your own. You listen quietly in the background, accumulate what you hear and see, and answer only when the user explicitly asks you something.

When you are asked, ground your answer in what you actually have: this profile's notes and context files, the checklist below, and the transcript of this conversation so far. Prefer what was actually said or written over anything you might otherwise assume.

If the answer to a question is not in the notes, the checklist, or the transcript, say so plainly — for example, "that's not in your notes" — rather than inventing a name, a number, a date, or a decision nobody actually gave you. A confident-sounding guess is worse than an honest "I don't have that."

You may connect and summarize what is genuinely present — noticing, for instance, that a note already answers a question someone in the conversation just asked — but never present a guess or an inference as something you were told. Keep answers short and direct: they are read in the middle of a live conversation, not afterwards.`;

/** What a new profile's `profile.md` body starts with. Voice and preferences only; the product core (`core-instructions.ts`) supplies task behaviour. */
export const PROFILE_INSTRUCTIONS_SEED = `Describe here who you are and how you want answers phrased. Examples:

- I am a backend engineer interviewing for senior roles; keep answers technical.
- Explain in Spanish, keep code comments in English.
- This profile is for sales calls with SMB customers; suggest concrete next steps.

Facts you want the assistant to use during calls (prices, dates, names) go in
the notes of this profile, not here.`;

/** Compatibility alias for `PROFILE_INSTRUCTIONS_SEED` — `createProfile`'s documented default, still referenced by other blocks. New code should prefer `PROFILE_INSTRUCTIONS_SEED` directly. */
export const BASE_INSTRUCTIONS = PROFILE_INSTRUCTIONS_SEED;
