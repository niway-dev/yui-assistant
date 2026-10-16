import type { AccountPlan } from "@/lib/account";
import { PLAN_COPY, formatDate, formatUsd, yearlyUsd } from "@/lib/account/plan";
import { PageHeading } from "./page-heading";

function nextCharge(plan: AccountPlan | null): { amount: string; detail: string } {
  if (plan === null) return { amount: "—", detail: "Pick a plan to see your next charge." };
  const name = PLAN_COPY[plan.kind].name;
  if (plan.status === "canceled") return { amount: "—", detail: "No upcoming charge." };
  const amount = formatUsd(yearlyUsd(plan));
  if (plan.status === "trial" && plan.trialEndsAt === null) {
    return { amount, detail: `${name} yearly · after your trial ends` };
  }
  if (plan.status === "trial" && plan.trialEndsAt !== null) {
    return { amount, detail: `${name} yearly · ${formatDate(plan.trialEndsAt, true)}` };
  }
  return { amount, detail: `${name} yearly` };
}

/**
 * Billing is not integrated yet (no payment provider, no invoices), so this
 * tab shows only what the plan implies and an honest empty state — never
 * placeholder card or invoice data.
 */
export function BillingTab({ plan }: { plan: AccountPlan | null }) {
  const charge = nextCharge(plan);
  return (
    <>
      <PageHeading id="billing-heading" title="Billing">
        Taxes and invoices will come from our payment provider once billing starts.
      </PageHeading>
      <div className="yd-grid">
        <div className="yd-card">
          <h2 className="yd-label">PAYMENT METHOD</h2>
          <p className="yd-body yd-top">
            No payment method on file. You’ll add one before your trial ends.
          </p>
        </div>
        <div className="yd-card">
          <h2 className="yd-label">NEXT CHARGE</h2>
          <div className="yd-price-amount yd-top">{charge.amount}</div>
          <div className="yd-small yd-faint">{charge.detail}</div>
        </div>
      </div>
      <div className="yd-card">
        <h2 className="yd-label">INVOICES</h2>
        <p className="yd-body yd-top">
          Billing starts when your trial ends. Invoices will appear here.
        </p>
      </div>
    </>
  );
}
