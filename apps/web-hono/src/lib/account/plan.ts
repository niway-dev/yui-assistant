import type { AccountPlan, PlanKind } from "./types";

const DAY_MS = 86_400_000;

export interface PlanCopy {
  name: string;
  desc: string;
  priceMonthlyUsd: number;
}

export const PLAN_COPY: Record<PlanKind, PlanCopy> = {
  license: {
    name: "License",
    desc: "Pay for the software. You bring local models or your own API keys.",
    priceMonthlyUsd: 8,
  },
  cloud: {
    name: "Yui Cloud",
    desc: "Reasoning models included. Nothing to configure in the app.",
    priceMonthlyUsd: 24,
  },
};

export function otherPlan(kind: PlanKind): PlanKind {
  return kind === "cloud" ? "license" : "cloud";
}

/** Whole days until `trialEndsAt`, rounded up, never negative. */
export function trialDaysLeft(trialEndsAt: string, now: Date): number {
  return Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - now.getTime()) / DAY_MS));
}

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatDate(iso: string, withYear = false): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function yearlyUsd(plan: AccountPlan): number {
  return plan.priceMonthlyUsd * 12;
}

/** Status badge text, e.g. "Trial · 9 days left". */
export function statusLabel(plan: AccountPlan, now: Date): string {
  if (plan.status === "canceled") return "Canceled";
  if (plan.status === "active") return "Active";
  if (plan.trialEndsAt === null) return "Trial starts when you activate a Mac";
  const days = trialDaysLeft(plan.trialEndsAt, now);
  if (days === 0) return "Trial ends today";
  return `Trial · ${days} ${days === 1 ? "day" : "days"} left`;
}

/** The "next charge" sentence shown on the plan card. */
export function nextChargeLine(plan: AccountPlan): string {
  const yearly = formatUsd(yearlyUsd(plan));
  if (plan.status === "canceled") return "Canceled. You won’t be charged again.";
  if (plan.status === "trial") {
    if (plan.trialEndsAt === null) {
      return `First charge after your trial ends · ${yearly} yearly. Cancel before and you won’t be charged.`;
    }
    return `First charge ${formatDate(plan.trialEndsAt)} · ${yearly} yearly. Cancel before and you won’t be charged.`;
  }
  return `Billed yearly · ${yearly}.`;
}

export function relativeTime(iso: string, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function initialsOf(user: { email: string; name: string | null }): string {
  const source = user.name?.trim() || user.email.split("@")[0] || "?";
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
