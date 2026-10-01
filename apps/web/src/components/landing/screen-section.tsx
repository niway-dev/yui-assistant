import { useTranslations } from "@invisible-assistant/i18n";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

export function ScreenSection() {
  const t = useTranslations("landing.screen");
  const { ref, state } = useReveal<HTMLDivElement>();

  const bars = [
    { key: "segmentEdu", height: 28 },
    { key: "segmentGov", height: 40 },
    { key: "segmentSmb", height: 76 },
    { key: "segmentMid", height: 34 },
    { key: "segmentEnt", height: 22 },
  ] as const;

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="screen">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t("headline")}
          </h2>
          <p className="mt-4 max-w-[520px] text-base text-muted-foreground">{t("body")}</p>
        </div>

        <div ref={ref} data-reveal={state} className="space-y-4">
          {/* The dashboard mock, framed by pink capture-corner brackets. */}
          <div
            aria-hidden="true"
            className="relative rounded-2xl border border-border/60 bg-card p-5 shadow-lg"
          >
            <span className="absolute -top-1 -left-1 size-5 rounded-tl-xl border-t-2 border-l-2 border-screen" />
            <span className="absolute -top-1 -right-1 size-5 rounded-tr-xl border-t-2 border-r-2 border-screen" />
            <span className="absolute -bottom-1 -left-1 size-5 rounded-bl-xl border-b-2 border-l-2 border-screen" />
            <span className="absolute -bottom-1 -right-1 size-5 rounded-br-xl border-b-2 border-r-2 border-screen" />

            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-foreground">{t("dashboardTitle")}</span>
              <span className="rounded-full bg-screen/15 px-2 py-0.5 font-mono text-[10px] text-screen">
                {t("dashboardTag")}
              </span>
            </div>
            <div className="mt-4 flex h-24 items-end gap-3">
              {bars.map((bar) => (
                <div key={bar.key} className="flex flex-1 flex-col items-center gap-1">
                  <div
                    className={`w-full rounded-t ${bar.key === "segmentSmb" ? "bg-screen" : "bg-muted-foreground/30"}`}
                    style={{ height: bar.height }}
                  />
                  <span className="font-mono text-[10px] text-muted-foreground">{t(bar.key)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-3">
            <YuiMascot size={40} />
            <p className="font-serif text-lg italic text-screen">{t("quote")}</p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-lg">
            <p className="text-sm text-muted-foreground">{t("answerBody")}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
