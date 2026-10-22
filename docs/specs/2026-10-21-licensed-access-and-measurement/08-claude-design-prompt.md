# Claude Design — critical product review prompt

> Ready to copy. Attach this folder's README and documents 01–07. If Claude Design cannot access the repository, also attach screenshots/current copy and the referenced code excerpts; it must mark inaccessible evidence rather than invent an inspection. This is a review of proposed product behavior, not permission to implement.

```text
Review Yui's licensed-access and launch-measurement design. Read README.md and
01-domain.md through 07-verification-and-delivery.md in the attached packet.
The product is a Mac conversation/screen assistant with Local and BYOK modes;
hosted Yui Cloud is not available. The website is askyui.app.

Your task is to challenge the offer and the user journey, not to approve them
because the documents look complete. Distinguish current product behavior,
owner-settled direction, and unapproved recommendations. Do not invent prices,
implemented quotas, working payments, release availability, or legal facts.

OWNER-SETTLED DIRECTION
- Public download before login; sign-in required before use.
- A paid Yui software license covers Local and BYOK. BYOK API fees are separate.
- Five useful trial sessions in one shared pool per account. No duration cutoff
  or per-answer cap for those Local/BYOK sessions. Local may get extra
  promotional room; routine BYOK trial extensions are not offered.
- A session counts the first time Yui delivers the result of an action the user
  requested (Ask, Explain, a requested summary). Transcription alone, the
  scripted practice, key tests, failed attempts and the automatic post-session
  summary never count. Transcription-only use is accepted without consumption.
- The first public release is explicit early access while no purchase works:
  a separate promotion that spends no trial, shows no countdown and promises
  nothing permanent. Enabling checkout does not end it; the transition needs a
  notice and an effective date.
- Trial authorization is online at session start. Paid access works offline
  through a signed, bounded authorization (validity and recovery still open).
- Existing local content stays readable and exportable after access expires.
- Free access is not promised forever. The operator can evolve promotions and
  later require a subscription, with honest notice and paid commitments respected.
- Minimal web measurement is wanted. Desktop diagnostics are optional and off
  initially. Analytics cannot be required to obtain paid/trial access.
- Prompt portability is only an idea to evaluate, not permission to upload profiles.

PRIORITY
Download, the offer, early access and the transition to a license come first.
Exhausted-trial and expired-license states must be designed, but they do not
block the first early-access launch.

FIRST: CHALLENGE THE CONSEQUENCES OF THESE DECISIONS
1. Early access is the first public state. Design how someone enters it, how
   "free during early access" is disclosed, and how the later transition to the
   five-session trial and the license is announced with a notice and an
   effective date. Do not invent dates or claim the promotion is live.
2. One shared five-session pool is decided. Make a Local-only extension
   understandable without suggesting the BYOK trial was replenished.
3. The counting rule is decided: the first AI result of an explicit user
   action; transcription alone and the automatic summary never count. Design
   how the app explains this before and after the first counted session, and
   the accidental-start case. Do not reintroduce a duration threshold.
4. What should a user see when the trial ends but checkout is not yet available?
   No dead Subscribe buttons, hidden forced purchases, or fabricated prices.
5. Explain software subscription versus inference provider cost, and “Local
   processing” versus “periodic account/license connectivity.”
6. Challenge the developer/interview use case with a concrete permitted workflow.
   Do not promise job outcomes or disguise the actual product for provider review.

THEN DESIGN THE IMPORTANT STATES
- Landing: actual download available/unavailable and unsupported platform;
  clear primary Download and secondary demonstration; EN and ES copy candidates.
- License offer: Local + BYOK together, hosted Cloud clearly coming soon.
- Early-access account, unused trial, partly used trial, fifth active session,
  exhausted trial, Local extension, paid license, cancellation until period end,
  expiry and reconnect-required states.
- Setup failure/practice that spends nothing; explain what qualifies a session.
- Current session continues even when the next one will require a license.
- Local-extension user tries a BYOK action; no implicit upgrade.
- Separate optional analytics/diagnostics preference, equal decline, understandable
  identity linkage, no claim that every downloader is identifiable.
- Existing history/read/export after expiry. Call out this recommended rule as
  awaiting owner approval instead of treating it as an implemented capability.
- Prompt-only save/restore as a separate optional concept, with content disclosure,
  confidentiality restriction, conflicts and remote deletion.

OUTPUT
1. A one-minute verdict: what is coherent, what blocks a trustworthy release.
2. Ranked issues: affected document/state, concrete user misunderstanding or
   failure, evidence available/missing, and a recommended correction.
3. A domain-language consistency review. Do not collapse account session,
   conversation session, trial unit, credit, grant and subscription.
4. A state map and focused mockups for the highest-risk states, not just a hero.
5. An EN/ES copy table labeled by prerequisite (usable now / only after feature
   ships / requires owner decision).
6. A decision list with options, strongest downside, recommendation, and what
   implementation must wait for. Do not silently decide technical offline,
   billing, retention or legal contracts through visual design.

The packet's concerns are a starting point, not the limit of your review.
Flag consequences of owner-settled choices; do not reverse them silently.
Return reusable artifacts in English, with localized copy in its actual language.
```
