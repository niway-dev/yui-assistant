import { FAQ } from "./copy";
import { PageHeading } from "./page-heading";

export function HowTab() {
  return (
    <>
      <PageHeading id="how-heading" title="How the plans work">
        The short version of what you’re paying for.
      </PageHeading>
      <div className="yd-faq">
        {FAQ.map((item) => (
          <div key={item.q} className="yd-card yd-card--faq">
            <h2 className="yd-card-title">{item.q}</h2>
            <p className="yd-body">{item.a}</p>
          </div>
        ))}
      </div>
    </>
  );
}
