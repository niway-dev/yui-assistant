import { useTranslations } from "@invisible-assistant/i18n";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { Waveform } from "./waveform";

export function ListenSection() {
  const t = useTranslations("landing.listen");

  return (
    <section id="how-it-works" className="mx-auto max-w-[1100px] px-4 py-20 md:py-28">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="call">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-[-0.035em] leading-[1.05] text-foreground md:text-6xl">
            {t("headline")}
          </h2>
          <p className="mt-4 text-base font-medium text-foreground/90">{t("lead")}</p>
          <p className="mt-2 max-w-[520px] text-base text-muted-foreground">{t("body")}</p>
        </div>

        <div className="reveal rounded-2xl border border-border/60 bg-card p-6 shadow-lg">
          <div className="flex items-center gap-5">
            {/* YOU row / hairline / THEM row. */}
            <div aria-hidden="true" className="flex-1 space-y-3">
              <div className="flex items-center gap-3">
                <span className="w-10 shrink-0 font-mono text-[11px] text-brand-text">
                  {t("youLabel")}
                </span>
                <Waveform colorClass="bg-brand-text" className="flex-1" />
              </div>
              <div className="h-px bg-border" />
              <div className="flex items-center gap-3">
                <span className="w-10 shrink-0 font-mono text-[11px] text-call">
                  {t("themLabel")}
                </span>
                <Waveform colorClass="bg-call" className="flex-1" />
              </div>
            </div>
            <div aria-hidden="true" className="h-16 w-px shrink-0 bg-border" />
            <YuiMascot size={44} />
          </div>

          <div className="mt-5 space-y-1.5 font-mono text-xs text-muted-foreground">
            <p>
              <span className="text-call">{t("line1Time")}</span> {t("line1")}
            </p>
            <p>
              <span className="text-brand-text">{t("line2Time")}</span> {t("line2")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
