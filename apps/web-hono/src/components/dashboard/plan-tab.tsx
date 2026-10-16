import { useState } from "react";
import {
  ArrowLeftRight,
  AudioLines,
  Cloud,
  KeyRound,
  MessagesSquare,
  Scan,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useCancelPlan, useSelectPlan, type Account, type PlanKind } from "@/lib/account";
import { PLAN_COPY, nextChargeLine, otherPlan, statusLabel } from "@/lib/account/plan";
import { runsFor } from "./copy";
import { PageHeading } from "./page-heading";

const PLAN_ICON: Record<PlanKind, LucideIcon> = { license: KeyRound, cloud: Cloud };
const RUN_ICON: Record<string, LucideIcon> = {
  transcription: AudioLines,
  reasoning: Sparkles,
  threads: MessagesSquare,
  screen: Scan,
};

export function PlanTab({ account, now = new Date() }: { account: Account; now?: Date }) {
  const { plan } = account;
  return (
    <>
      <PageHeading id="plan-heading" title="Your plan">
        What you pay for, and what runs where.
      </PageHeading>
      {plan === null ? <PickAPlan /> : <CurrentPlan plan={plan} now={now} />}
    </>
  );
}

function PickAPlan() {
  const select = useSelectPlan();
  return (
    <>
      <p className="yd-note">You don’t have a plan yet. Pick one to start your trial.</p>
      <div className="yd-grid">
        {(["license", "cloud"] as const).map((kind) => {
          const copy = PLAN_COPY[kind];
          const Icon = PLAN_ICON[kind];
          return (
            <div key={kind} className="yd-card yd-card--plan">
              <div className="yd-plan-title">
                <Icon
                  size={18}
                  aria-hidden="true"
                  className={`yd-plan-icon yd-plan-icon--${kind}`}
                />
                <h2>{copy.name}</h2>
              </div>
              <p className="yd-body">{copy.desc}</p>
              <div className="yd-price">
                <span className="yd-price-amount">${copy.priceMonthlyUsd}</span>
                <span className="yd-muted">/ month, billed yearly</span>
              </div>
              <div className="yd-actions">
                <button
                  type="button"
                  className="yd-btn yd-btn--primary"
                  disabled={select.isPending}
                  onClick={() => select.mutate({ kind })}
                >
                  Choose {copy.name}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {select.isError ? (
        <p role="alert" className="yd-error">
          Couldn’t select the plan. Try again.
        </p>
      ) : null}
    </>
  );
}

function CurrentPlan({ plan, now }: { plan: NonNullable<Account["plan"]>; now: Date }) {
  const select = useSelectPlan();
  const cancel = useCancelPlan();
  const [confirming, setConfirming] = useState(false);
  const copy = PLAN_COPY[plan.kind];
  const Icon = PLAN_ICON[plan.kind];
  const other = otherPlan(plan.kind);
  const busy = select.isPending || cancel.isPending;

  return (
    <>
      <div className="yd-grid">
        <div className="yd-card yd-card--plan yd-card--accent">
          <div className="yd-plan-title">
            <Icon
              size={18}
              aria-hidden="true"
              className={`yd-plan-icon yd-plan-icon--${plan.kind}`}
            />
            <h2>{copy.name}</h2>
            <span className={`yd-badge yd-badge--${plan.status}`}>{statusLabel(plan, now)}</span>
          </div>
          <p className="yd-body">{copy.desc}</p>
          <div className="yd-price">
            <span className="yd-price-amount">${plan.priceMonthlyUsd}</span>
            <span className="yd-muted">/ month, billed yearly</span>
          </div>
          <p className="yd-small">{nextChargeLine(plan)}</p>
          <div className="yd-actions">
            <button
              type="button"
              className="yd-btn yd-btn--outline"
              disabled={busy}
              onClick={() => select.mutate({ kind: other })}
            >
              <ArrowLeftRight size={14} aria-hidden="true" />
              Switch to {PLAN_COPY[other].name}
            </button>
            {plan.status === "canceled" ? null : confirming ? (
              <>
                <button
                  type="button"
                  className="yd-btn yd-btn--danger"
                  disabled={busy}
                  onClick={() =>
                    cancel.mutate(undefined, { onSettled: () => setConfirming(false) })
                  }
                >
                  Yes, cancel plan
                </button>
                <button
                  type="button"
                  className="yd-btn yd-btn--ghost"
                  onClick={() => setConfirming(false)}
                >
                  Keep plan
                </button>
              </>
            ) : (
              <button
                type="button"
                className="yd-btn yd-btn--ghost"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Cancel plan
              </button>
            )}
          </div>
          {select.isError || cancel.isError ? (
            <p role="alert" className="yd-error">
              That didn’t go through. Try again.
            </p>
          ) : null}
        </div>

        <div className="yd-card yd-card--table">
          <h2 className="yd-label">WHAT RUNS WHERE</h2>
          <ul className="yd-runs">
            {runsFor(plan.kind).map((row) => {
              const RunIcon = RUN_ICON[row.key];
              return (
                <li key={row.key}>
                  <RunIcon size={15} aria-hidden="true" className="yd-run-icon" />
                  <span className="yd-run-key">{row.label}</span>
                  <span className={`yd-run-value yd-run-value--${row.tone}`}>{row.value}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {plan.kind === "cloud" ? (
        <div className="yd-card">
          <h2 className="yd-card-title">Cloud usage</h2>
          <p className="yd-body">Usage tracking starts with Yui Cloud.</p>
        </div>
      ) : (
        <div className="yd-card">
          <h2 className="yd-card-title">Models and keys</h2>
          <p className="yd-body">
            Keys live in the app’s Settings → Answers, stored in your Mac’s Keychain. They never
            reach this account. Local models run on Apple silicon with no key at all.
          </p>
        </div>
      )}
    </>
  );
}
