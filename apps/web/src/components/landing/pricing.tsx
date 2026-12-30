import { Check } from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { useLanding } from "./copy";
import { ACCOUNT_SIGN_UP_HREF, SECTION } from "./site-links";

/**
 * Home pricing during early access: 3 sessions without an account, 5 more with
 * an account, then free until licenses open (ADR-0095, narrowing ADR-0075).
 * Local and bring-your-own-AI are free for now, with a paid license planned,
 * and Yui Cloud is shown as not available, with no price or allowance.
 *
 * Nothing is on sale yet (no Polar product, no checkout). When a verified
 * download exists, the free cards lead to it; otherwise they lead to account
 * creation, as Cloud still does. When the license has a price and checkout
 * exists, the Local and bring-your-own-AI cards are the ones to change.
 */
export function Pricing() {
  const { copy } = useLanding();
  const p = copy.pricing;
  const freeHref = DOWNLOAD_URL ?? ACCOUNT_SIGN_UP_HREF;
  const plans = [
    {
      key: "local",
      name: p.local.name,
      price: p.free,
      per: null,
      sub: p.local.sub,
      items: [p.local.item1, p.local.item2, p.local.item3],
      cta: DOWNLOAD_URL !== null ? copy.cta.download : p.local.cta,
      href: freeHref,
      tag: p.earlyAccess,
      highlight: false,
    },
    {
      key: "cloud",
      name: p.cloud.name,
      price: p.cloud.price,
      per: null,
      sub: p.cloud.sub,
      items: [p.cloud.item1, p.cloud.item2],
      cta: p.cloud.cta,
      href: ACCOUNT_SIGN_UP_HREF,
      tag: p.cloud.tag,
      highlight: false,
    },
    {
      key: "byo",
      name: p.byo.name,
      price: p.free,
      per: null,
      sub: p.byo.sub,
      items: [p.byo.item1, p.byo.item2, p.byo.item3],
      cta: DOWNLOAD_URL !== null ? copy.cta.download : p.byo.cta,
      href: freeHref,
      tag: p.earlyAccess,
      highlight: false,
    },
  ];

  return (
    <section id={SECTION.pricing} className="y-section" aria-labelledby="pricing-title">
      <div className="y-copy--wide">
        <h2 id="pricing-title" className="y-h2">
          {p.headline}
        </h2>
        <p className="y-body">{p.body}</p>
        <p className="y-fineprint y-plan-counts">{p.counts}</p>
      </div>
      <ul className="y-card-grid">
        {plans.map((plan) => (
          <li
            key={plan.key}
            className="y-card y-plan"
            data-highlight={plan.highlight ? "true" : undefined}
          >
            <div className="y-card-head">
              <h3 className="y-card-name">{plan.name}</h3>
              {plan.tag ? <span className="y-plan-tag">{plan.tag}</span> : null}
            </div>
            <p className="y-plan-price">
              <span className="y-plan-amount">{plan.price}</span>
              {plan.per ? <span className="y-plan-per">{plan.per}</span> : null}
            </p>
            <p className="y-plan-sub">{plan.sub}</p>
            <ul className="y-plan-items">
              {plan.items.map((item) => (
                <li key={item}>
                  <Check size={14} strokeWidth={2} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            <a
              className={`y-btn y-btn--lg ${plan.highlight ? "y-btn--primary" : "y-btn--outline"}`}
              href={plan.href}
            >
              {plan.cta}
            </a>
          </li>
        ))}
      </ul>
      <p className="y-fineprint y-plan-note">{p.note}</p>
    </section>
  );
}
