import { useTranslations } from "@invisible-assistant/i18n";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

export function ListenSection() {
  const t = useTranslations("landing.listen");
  const { ref, state } = useReveal<HTMLDivElement>();

  return (
    <section id="how-it-works" className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="call">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t("headline")}
          </h2>
          <p className="mt-4 text-base font-medium text-foreground/90">{t("lead")}</p>
          <p className="mt-2 max-w-[520px] text-base text-muted-foreground">{t("body")}</p>
        </div>

        <div
          ref={ref}
          data-reveal={state}
          className="rounded-2xl border border-border/60 bg-card p-6 shadow-lg"
        >
          <div aria-hidden="true" className="flex items-center gap-4">
            <div className="flex flex-1 items-center justify-center gap-1">
              {[8, 14, 6, 18, 10].map((h, i) => (
                <span
                  key={i}
                  className="yui-waveform-bar w-1 rounded-full bg-brand-text"
                  style={{ height: h, animationDelay: `${i * 100}ms` }}
                />
              ))}
            </div>
            <div className="h-16 w-px bg-border" />
            <YuiMascot size={44} />
            <div className="h-16 w-px bg-border" />
            <div className="flex flex-1 items-center justify-center gap-1">
              {[6, 16, 9, 12, 7].map((h, i) => (
                <span
                  key={i}
                  className="yui-waveform-bar w-1 rounded-full bg-call"
                  style={{ height: h, animationDelay: `${i * 130}ms` }}
                />
              ))}
            </div>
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
