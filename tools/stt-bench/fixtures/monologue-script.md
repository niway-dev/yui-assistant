# Monologue script — read aloud, one take

This text is the reference transcript. It is deliberately full of the things
Whisper gets wrong today: proper nouns, digits, negations, and repeated
phrases. Read at your normal speed. A stumble is fine; do not restart.

**Part 1 — read normally, hands off the desk.**

> Good morning everyone, this is the standup for Tuesday. I am Cristian, and
> I am working on the router issue with Nicolas and Ana. Yesterday I reviewed
> fourteen pull requests, and I merged nine of them. The other five are still
> blocked. The deployment to staging failed twice, at 9:40 and again at 11:15,
> so we rolled back to version 2.7.3 and everything is stable now. I do not
> think the problem is in the database layer. I repeat, it is not the database
> layer. Mariana found the same behaviour in the Kubernetes logs last Friday,
> around six in the evening.

**Part 2 — keep reading, and now type on your keyboard and knock on the desk
while you speak.** This is the only part where you make noise.

> So today I have three goals. First, finish the migration from Swagger to
> Scaladoc, which is about sixty percent done. Second, pair with Andrea on the
> authentication bug, the one where the token expires after thirty minutes
> instead of twenty four hours. Third, write the postmortem for the incident
> on September eighteenth. I will not have time for the API refactor, so
> Sebastian said he would take it. We should not ship on Friday. I say it
> again, we should not ship on Friday.

**Part 3 — read normally again, hands off the desk.**

> One more thing before I hand over. The customer from Lima reported that the
> export takes more than forty five seconds for a file with twelve thousand
> rows. Gabriela measured it on her M4 Pro and got the same number. It is not
> a network problem, because it happens offline too. That is all from my side,
> thank you, back to you.

Now continue with `short-answers.md`.
