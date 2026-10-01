import { useTranslations } from "@invisible-assistant/i18n";
import { Check } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { useReveal } from "./use-reveal";

export function PrivacySection() {
  const t = useTranslations("landing.privacy");
  const { ref, state } = useReveal<HTMLUListElement>();

  const items = [
    t("checklistItem1"),
    t("checklistItem2"),
    t("checklistItem3"),
    t("checklistItem4"),
    t("checklistItem5"),
  ];

  return (
    <section id="privacy" className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="grey">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t("headline")}
          </h2>
        </div>

        <ul
          ref={ref}
          data-reveal={state}
          className="space-y-3 rounded-2xl border border-border/60 bg-card p-6 shadow-lg"
        >
          {items.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm text-foreground/90">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
