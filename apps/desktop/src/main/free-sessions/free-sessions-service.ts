import { randomUUID } from "node:crypto";
import {
  ACCOUNT_FREE_SESSIONS,
  LOCAL_FREE_SESSIONS,
  charge,
  decideAccess,
  type ChargeTarget,
  type FreeSessionsAccount,
  type FreeSessionsLedger,
  type FreeSessionsRefusal,
  type LedgerEntry,
  type TrialEnforcement,
} from "@invisible-assistant/overlay-core/free-sessions";
import type { FreeSessionsNext, FreeSessionsView } from "@shared/types";
import type { AccountService, TrialClaimPort } from "../account/account-service";
import { log } from "../observability/log";
import type { FreeSessionsLedgerStore } from "./ledger-store";

/** The session identity every check is about: the current session's id and its original start time. */
export interface FreeSessionsSession {
  sessionId: string;
  startedAt: number;
}

export type FreeSessionsCheckResult =
  | { ok: true; charge(): void }
  | { ok: false; code: FreeSessionsRefusal };

/** What `runAsk`/`runRecap` and the History IPC handlers need from the service. */
export interface FreeSessionsGate {
  check(session: FreeSessionsSession): FreeSessionsCheckResult;
}

export interface FreeSessionsServiceOptions {
  ledger: FreeSessionsLedgerStore;
  account: Pick<AccountService, "trialAccount" | "onChange" | "onTrialChange" | "refresh">;
  /** `false` for a build with no web origin: never gated (ADR-0095 decision 8). */
  canSignIn: boolean;
  /** Injected in tests; defaults to `randomUUID`. */
  newClaimId?: () => string;
}

/**
 * The desktop side of ADR-0095: checks whether an answer, recap or manual
 * History action may run, charges the session when its first result is
 * delivered, and keeps the local ledger in step with the account's trial
 * claims. The returned charge target is fixed when `check` runs, so signing
 * out or switching account mid-answer still charges the original pool.
 *
 * Every charge is synchronous, idempotent per session and never throws: a
 * delivered answer cannot become an error because the ledger failed to write.
 */
export class FreeSessionsService implements FreeSessionsGate, TrialClaimPort {
  private ledger: FreeSessionsLedger;
  private readonly listeners = new Set<(view: FreeSessionsView) => void>();
  private readonly newClaimId: () => string;
  private lastViewKey: string;

  constructor(private readonly options: FreeSessionsServiceOptions) {
    this.newClaimId = options.newClaimId ?? randomUUID;
    this.ledger = options.ledger.load();
    options.account.onChange(() => this.emit());
    options.account.onTrialChange(() => this.emit());
    this.lastViewKey = JSON.stringify(this.getView());
  }

  check(session: FreeSessionsSession): FreeSessionsCheckResult {
    const ledger = this.ledger;
    const decision = decideAccess({
      sessionId: session.sessionId,
      sessionStartedAt: session.startedAt,
      ledger,
      account: this.accountForPolicy(),
      canSignIn: this.options.canSignIn,
      // Step 03 never grants a license; existing `account_plan` rows are not licenses (ADR-0095 decision 10).
      hasLicense: false,
    });
    if (!decision.allowed) return { ok: false, code: decision.refusal };

    // Bound now: a later sign-out or account switch cannot move this charge.
    const target = decision.charge;
    let charged = false;
    return {
      ok: true,
      charge: () => {
        if (charged || target === null) return;
        charged = true;
        try {
          this.chargeNow(session.sessionId, target);
        } catch (error) {
          log("warn", "free-sessions.charge.failed", {
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    };
  }

  getView(): FreeSessionsView {
    const localUsed = this.ledger.entries.filter((entry) => entry.to === "local").length;
    const identity = this.options.account.trialAccount();
    const enforcement: TrialEnforcement = identity?.trial?.enforcement ?? "soft";
    let account: FreeSessionsView["account"] = null;
    if (identity !== null && identity.accountId !== null && identity.trial !== null) {
      const claimed = unionClaimIds(
        identity.trial.claimIds,
        this.unsentClaims(identity.origin, identity.accountId),
      );
      account = { used: claimed.size, included: ACCOUNT_FREE_SESSIONS };
    }
    return {
      local: { used: localUsed, included: LOCAL_FREE_SESSIONS },
      account,
      enforcement,
      next: this.nextState(localUsed, identity),
      canSignIn: this.options.canSignIn,
    };
  }

  onChange(listener: (view: FreeSessionsView) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** `TrialClaimPort`: unsent claims of one origin and account, oldest first, no duplicates. */
  unsentClaims(origin: string, accountId: string): string[] {
    const seen = new Set<string>();
    const claims: string[] = [];
    for (const entry of this.ledger.entries) {
      if (
        entry.to !== "account" ||
        entry.origin !== origin ||
        entry.accountId !== accountId ||
        entry.sent ||
        seen.has(entry.claimId)
      ) {
        continue;
      }
      seen.add(entry.claimId);
      claims.push(entry.claimId);
    }
    return claims;
  }

  /** `TrialClaimPort`: a 200 from the claims endpoint marks the accepted claims sent. */
  markClaimsSent(origin: string, accountId: string, claimIds: readonly string[]): void {
    const accepted = new Set(claimIds);
    if (accepted.size === 0) return;
    let changed = false;
    const entries = this.ledger.entries.map((entry): LedgerEntry => {
      if (
        entry.to !== "account" ||
        entry.origin !== origin ||
        entry.accountId !== accountId ||
        entry.sent ||
        !accepted.has(entry.claimId)
      ) {
        return entry;
      }
      changed = true;
      return { ...entry, sent: true };
    });
    if (!changed) return;
    this.setLedger({ ...this.ledger, entries });
  }

  private accountForPolicy(): FreeSessionsAccount | null {
    const identity = this.options.account.trialAccount();
    if (identity === null) return null;
    return { origin: identity.origin, accountId: identity.accountId, trial: identity.trial };
  }

  private chargeNow(sessionId: string, target: ChargeTarget): void {
    if (this.ledger.entries.some((entry) => entry.sessionId === sessionId)) return;
    // Only an account charge needs a claim id; a local entry carries none.
    const claimId = target.to === "account" ? this.newClaimId() : "";
    const next = charge(this.ledger, target, sessionId, claimId);
    if (next === this.ledger) return;
    this.setLedger(next);
    if (target.to === "account") this.requestClaimSync();
  }

  private setLedger(next: FreeSessionsLedger): void {
    this.ledger = next;
    try {
      this.options.ledger.save(next);
    } catch (error) {
      log("warn", "free-sessions.ledger.save_failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
    this.emit();
  }

  /** Sends the new claim right away (and refreshes the trial); offline leaves it queued. */
  private requestClaimSync(): void {
    try {
      void this.options.account.refresh().catch((error: unknown) => {
        log("warn", "free-sessions.claim-sync.failed", {
          message: error instanceof Error ? error.message : String(error),
        });
      });
    } catch (error) {
      log("warn", "free-sessions.claim-sync.failed", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private nextState(
    localUsed: number,
    identity: ReturnType<AccountService["trialAccount"]>,
  ): FreeSessionsNext {
    if (!this.options.canSignIn) return "open";
    if (localUsed < LOCAL_FREE_SESSIONS) return "open";
    if (identity === null) return "sign-in-required";
    if (identity.accountId === null || identity.trial === null) return "open";
    const claimed = unionClaimIds(
      identity.trial.claimIds,
      this.unsentClaims(identity.origin, identity.accountId),
    );
    if (claimed.size < ACCOUNT_FREE_SESSIONS) return "open";
    return identity.trial.enforcement === "soft" ? "soft-exhausted" : "trial-exhausted";
  }

  private emit(): void {
    const view = this.getView();
    const key = JSON.stringify(view);
    if (key === this.lastViewKey) return;
    this.lastViewKey = key;
    for (const listener of this.listeners) listener(view);
  }
}

function unionClaimIds(server: readonly string[], unsent: readonly string[]): Set<string> {
  return new Set([...server, ...unsent]);
}
