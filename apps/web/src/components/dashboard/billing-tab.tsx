import { PageHeading } from "./page-heading";

/**
 * Billing is not live (no payment provider, no invoices; ADR-0075 decision 8), so this
 * tab shows only the early-access state — never placeholder card or invoice data.
 */
export function BillingTab() {
  return (
    <>
      <PageHeading id="billing-heading" title="Billing">
        Taxes and invoices will come from our payment provider once billing starts.
      </PageHeading>
      <div className="yd-grid">
        <div className="yd-card">
          <h2 className="yd-label">PAYMENT METHOD</h2>
          <p className="yd-body yd-top">None needed during early access.</p>
        </div>
        <div className="yd-card">
          <h2 className="yd-label">NEXT CHARGE</h2>
          <div className="yd-price-amount yd-top">—</div>
          <div className="yd-small yd-faint">Nothing is charged during early access.</div>
        </div>
      </div>
      <div className="yd-card">
        <h2 className="yd-label">INVOICES</h2>
        <p className="yd-body yd-top">
          Billing starts later, with notice and an effective date. Invoices will appear here.
        </p>
      </div>
    </>
  );
}
