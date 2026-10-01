import { useTranslations } from "@invisible-assistant/i18n";
import { YuiMascot } from "./yui-mascot";

export function TogetherSection() {
  const t = useTranslations("landing.together");

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-20 text-center md:py-28">
      <h2 className="mx-auto max-w-[640px] text-3xl font-bold tracking-[-0.035em] leading-[1.05] text-foreground md:text-6xl">
        {t("headline")}
      </h2>

      <div className="reveal mx-auto mt-14 max-w-[900px]">
        <div className="grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-border/60 bg-card p-5 text-left shadow-lg">
            <div aria-hidden="true" className="flex items-center gap-1">
              {[7, 13, 6, 10].map((h, i) => (
                <span
                  key={i}
                  className="yui-waveform-bar w-1 rounded-full bg-call"
                  style={{ height: h, animationDelay: `${i * 110}ms` }}
                />
              ))}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{t("cardListen")}</p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-card p-5 text-left shadow-lg">
            <div aria-hidden="true" className="flex gap-2 font-mono text-[10px] text-brand-text">
              <span className="rounded bg-brand-text/10 px-1.5 py-0.5">
                {t("cardContextFilePricing")}
              </span>
              <span className="rounded bg-brand-text/10 px-1.5 py-0.5">
                {t("cardContextFileNotes")}
              </span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{t("cardContext")}</p>
          </div>

          <div className="rounded-2xl border border-border/60 bg-card p-5 text-left shadow-lg">
            <div aria-hidden="true" className="flex h-6 items-end gap-1">
              {[10, 16, 7, 12].map((h, i) => (
                <span key={i} className="w-1.5 rounded-t bg-screen" style={{ height: h }} />
              ))}
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{t("cardScreen")}</p>
          </div>
        </div>

        <ConnectorLines />

        <div className="flex justify-center">
          <YuiMascot variant="sparks" size={64} glow />
        </div>
      </div>

      <p className="mt-8 text-lg text-foreground/90">
        {t("closingLead")}
        <br />
        <span className="font-serif italic text-brand-text">{t("closingAccent")}</span>
      </p>
    </section>
  );
}

/**
 * From the bottom centre of each of the three cards above, down, merging
 * into a single line that runs into the mascot right below this. Stroke
 * colours: cyan (left card), violet (middle), pink (right) — issue #86.
 * Percentage-space viewBox (`preserveAspectRatio="none"`) so the curves
 * track the three-column grid's own card centres at any container width.
 */
function ConnectorLines() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 60"
      preserveAspectRatio="none"
      className="mx-auto block h-[60px] w-full max-w-[520px]"
    >
      <path
        d="M 16.6 0 C 16.6 28, 50 20, 50 40"
        fill="none"
        stroke="var(--color-call)"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.8"
      />
      <path
        d="M 83.4 0 C 83.4 28, 50 20, 50 40"
        fill="none"
        stroke="var(--color-screen)"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.8"
      />
      <path
        d="M 50 0 L 50 60"
        fill="none"
        stroke="var(--color-brand-text)"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.9"
      />
    </svg>
  );
}
