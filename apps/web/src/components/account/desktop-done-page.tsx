import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { authClient } from "@/lib/auth/auth-client";
import { decodeDesktopCode, desktopCallbackUrl, type DesktopQuery } from "@/lib/auth/desktop-auth";
import { AccountShell } from "./account-shell";
import { DESKTOP_COPY, DESKTOP_STRINGS } from "./copy";
import { InvalidLink } from "./desktop-auth-page";

/** How often the page looks for the cookie, and how long before it gives up. */
const POLL_MS = 100;
const GIVE_UP_MS = 10_000;
/** After this long without the app opening, the manual options appear. */
const FALLBACK_AFTER_MS = 4_000;

type Phase =
  | { kind: "waiting" }
  | { kind: "returning"; code: string; fallback: boolean }
  | { kind: "missing" };

/**
 * `/auth/desktop/done`: where every desktop sign-in lands (ADR-0059).
 *
 * The server set a short-lived, JS-readable cookie, `better-auth.yui-desktop`, when the sign-in
 * carried the app's query. This page waits for it (100 ms polls, up to 10 s), then:
 *
 * 1. keeps its value, because `ensureElectronRedirect()` deletes the cookie as it redirects;
 * 2. calls `ensureElectronRedirect()`, which opens `yui://auth/callback#token=<value>`;
 * 3. after about 4 s offers Open Yui (the same link) and Copy code (the kept value), for a link
 *    that did not reach the app. A development build is always in that case.
 *
 * The value is read from the cookie and never rebuilt here: one source for what the app receives.
 * A cookie for another `state` belongs to some other attempt and is ignored.
 */
export function DesktopDonePage({ query }: { query: DesktopQuery | null }) {
  if (!query) return <InvalidLink />;
  return <DesktopDone query={query} />;
}

function DesktopDone({ query }: { query: DesktopQuery }) {
  const [phase, setPhase] = useState<Phase>({ kind: "waiting" });

  useEffect(() => {
    const startedAt = Date.now();
    let redirect: ReturnType<typeof setInterval> | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;

    const poll = setInterval(() => {
      const code = authClient.electron.getAuthorizationCode();
      if (code && decodeDesktopCode(code)?.state === query.state) {
        clearInterval(poll);
        // Keep the value first: the redirect helper below deletes the cookie.
        setPhase({ kind: "returning", code, fallback: false });
        redirect = authClient.ensureElectronRedirect();
        fallback = setTimeout(
          () =>
            setPhase((current) =>
              current.kind === "returning" ? { ...current, fallback: true } : current,
            ),
          FALLBACK_AFTER_MS,
        );
      } else if (Date.now() - startedAt > GIVE_UP_MS) {
        clearInterval(poll);
        setPhase({ kind: "missing" });
      }
    }, POLL_MS);

    return () => {
      clearInterval(poll);
      if (redirect !== undefined) clearInterval(redirect);
      if (fallback !== undefined) clearTimeout(fallback);
    };
  }, [query.state]);

  if (phase.kind === "missing") {
    return (
      <AccountShell intro={DESKTOP_COPY.missing}>
        <p className="y-account-sent-body">{DESKTOP_STRINGS.missingBody}</p>
        <div className="y-account-note">
          <a href="/dashboard">{DESKTOP_STRINGS.dashboard}</a>
        </div>
      </AccountShell>
    );
  }

  if (phase.kind === "waiting") {
    return (
      <AccountShell intro={DESKTOP_COPY.finishing}>
        <p className="y-account-note" role="status">
          {DESKTOP_STRINGS.finishing}
        </p>
      </AccountShell>
    );
  }

  return (
    <AccountShell intro={DESKTOP_COPY.done}>
      <div className="y-account-sent" role="status">
        <div className="y-account-sent-title">
          <Check size={16} aria-hidden="true" />
          {DESKTOP_STRINGS.returning}
        </div>
        {phase.fallback ? <Fallback code={phase.code} /> : null}
      </div>
    </AccountShell>
  );
}

/** Open Yui again, or copy the code to paste into the app. */
function Fallback({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Clipboard blocked: the person can still use Open Yui.
    }
  };

  return (
    <>
      <div className="y-account-sent-body">{DESKTOP_STRINGS.fallbackHint}</div>
      <div className="y-account-sent-actions">
        <a href={desktopCallbackUrl(code)}>{DESKTOP_STRINGS.openYui}</a>
        <button type="button" onClick={() => void copy()}>
          {copied ? DESKTOP_STRINGS.copied : DESKTOP_STRINGS.copyCode}
        </button>
      </div>
      <div className="y-account-sent-body">{DESKTOP_STRINGS.pasteHint}</div>
    </>
  );
}
