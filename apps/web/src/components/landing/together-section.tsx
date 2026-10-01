import { useTranslations } from "@invisible-assistant/i18n";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

export function TogetherSection() {
  const t = useTranslations("landing.together");
  const { ref, state } = useReveal<HTMLDivElement>();

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-16 text-center md:py-24">
      <h2 className="mx-auto max-w-[640px] text-3xl font-bold tracking-tight text-foreground md:text-4xl">
        {t("headline")}
      </h2>

      <div
        ref={ref}
        data-reveal={state}
        className="relative mt-12 grid gap-8 md:grid-cols-[1fr_auto_1fr_auto_1fr]"
      >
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

        <ConnectorLine colorClass="text-call" />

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

        <ConnectorLine colorClass="text-brand-text" />

        <div className="rounded-2xl border border-border/60 bg-card p-5 text-left shadow-lg">
          <div aria-hidden="true" className="flex h-6 items-end gap-1">
            {[10, 16, 7, 12].map((h, i) => (
              <span key={i} className="w-1.5 rounded-t bg-screen" style={{ height: h }} />
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">{t("cardScreen")}</p>
        </div>
      </div>

      <div className="mt-10 flex justify-center">
        <YuiMascot variant="sparks" size={64} />
      </div>

      <p className="mt-6 text-lg text-foreground/90">
        {t("closingLead")}
        <br />
        <span className="font-serif italic text-brand-text">{t("closingAccent")}</span>
      </p>
    </section>
  );
}

/** A short gradient tick, standing in for the full connector line into the
 * mascot described in the issue — a decorative hint at the same cyan/violet/
 * pink colours rather than a literal path to a mascot several rows below. */
function ConnectorLine({ colorClass }: { colorClass: string }) {
  return (
    <div aria-hidden="true" className="hidden items-center justify-center md:flex">
      <span
        className={`h-px w-10 bg-gradient-to-r from-transparent via-current to-transparent ${colorClass}`}
      />
    </div>
  );
}
