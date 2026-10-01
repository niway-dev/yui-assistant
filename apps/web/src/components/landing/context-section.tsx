import { useTranslations } from "@invisible-assistant/i18n";
import { FileText } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

export function ContextSection() {
  const t = useTranslations("landing.context");
  const { ref, state } = useReveal<HTMLDivElement>();

  const files = [
    { name: t("filePricingName"), size: t("filePricingSize") },
    { name: t("fileInterviewName"), size: t("fileInterviewSize") },
    { name: t("fileAcmeName"), size: t("fileAcmeSize") },
  ];

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="grid gap-10 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <Eyebrow color="brand-text">{t("eyebrow")}</Eyebrow>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
            {t("headline")}
          </h2>
          <p className="mt-4 max-w-[520px] text-base text-muted-foreground">{t("body")}</p>
        </div>

        <div
          ref={ref}
          data-reveal={state}
          className="flex items-center gap-4 rounded-2xl border border-border/60 bg-card p-6 shadow-lg"
        >
          <div aria-hidden="true" className="flex-1 space-y-2">
            {files.map((file) => (
              <div
                key={file.name}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/40 px-3 py-2 font-mono text-xs text-muted-foreground"
              >
                <span className="flex items-center gap-2 text-foreground/90">
                  <FileText className="size-3.5 text-brand-text" />
                  {file.name}
                </span>
                <span>{file.size}</span>
              </div>
            ))}
          </div>
          <YuiMascot size={48} />
        </div>
      </div>
    </section>
  );
}
