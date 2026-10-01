import { useTranslations } from "@invisible-assistant/i18n";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

/** Mirrored layout (issue #86: "this section is mirrored: text on the right"). */
export function UnderstandSection() {
  const t = useTranslations("landing.understand");
  const { ref, state } = useReveal<HTMLDivElement>();

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div ref={ref} data-reveal={state} className="order-2 md:order-1">
          <div
            aria-hidden="true"
            className="space-y-1.5 bg-gradient-to-t from-transparent to-background/60 font-mono text-xs text-muted-foreground"
          >
            <p className="opacity-50">
              <span className="text-call">{t("transcriptLine1Time")}</span> {t("transcriptLine1")}
            </p>
            <p className="opacity-75">
              <span className="text-brand-text">{t("transcriptLine2Time")}</span>{" "}
              {t("transcriptLine2")}
            </p>
            <p>
              <span className="text-call">{t("transcriptLine3Time")}</span> {t("transcriptLine3")}
            </p>
          </div>

          <div className="mt-4 rounded-2xl border border-border/60 bg-card p-5 shadow-lg">
            <div className="flex items-center gap-2">
              <YuiMascot size={32} />
              <span className="text-sm font-semibold text-foreground">{t("answerPrompt")}</span>
            </div>
            {/* Decorative animation only — the answer text below it already
               carries the meaning, so this stays out of the a11y tree
               entirely rather than mixing aria-hidden with a live-region role. */}
            <div aria-hidden="true" className="mt-3 flex gap-1.5" data-label={t("thinkingLabel")}>
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="yui-thinking-dot size-2 rounded-full bg-thinking"
                  style={{ animationDelay: `${i * 180}ms` }}
                />
              ))}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{t("answerBody")}</p>
          </div>
        </div>

        <div className="order-1 max-w-[840px] md:order-2">
          <Eyebrow color="thinking">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t("headline")}
          </h2>
          <p className="mt-4 max-w-[480px] text-base text-muted-foreground">{t("body")}</p>
          <p className="mt-4 max-w-[480px] text-base text-foreground/90">
            {t("closingLead")}{" "}
            <span className="font-serif italic text-brand-text">{t("closingAccent")}</span>{" "}
            {t("closingTail")}
          </p>
        </div>
      </div>
    </section>
  );
}
