import { useTranslations } from "@invisible-assistant/i18n";
import { Check } from "lucide-react";
import { Eyebrow } from "./eyebrow";

export function PrivacySection() {
  const t = useTranslations("landing.privacy");

  const items = [
    t("checklistItem1"),
    t("checklistItem2"),
    t("checklistItem3"),
    t("checklistItem4"),
    t("checklistItem5"),
  ];

  return (
    <section id="privacy" className="mx-auto max-w-[1100px] px-4 py-20 md:py-28">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="grey">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-[-0.035em] leading-[1.05] text-foreground md:text-6xl">
            {t("headline")}
          </h2>
        </div>

        <ul className="reveal space-y-3 rounded-2xl border border-border/60 bg-card p-6 shadow-lg">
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
