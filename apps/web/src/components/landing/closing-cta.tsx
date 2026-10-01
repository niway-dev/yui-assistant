import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@invisible-assistant/web-ui";
import { Download } from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { YuiMascot } from "./yui-mascot";

export function ClosingCta() {
  const t = useTranslations("landing.closing");

  return (
    <section id="download" className="mx-auto max-w-[1100px] px-4 py-20 text-center md:py-28">
      <div className="flex justify-center">
        <YuiMascot variant="closed" size={72} />
      </div>

      <h2 className="mx-auto mt-6 max-w-[640px] text-3xl font-bold tracking-[-0.035em] leading-[1.05] text-foreground md:text-6xl">
        {t("headline")}
      </h2>
      <p className="mt-4 text-lg text-foreground/90">
        {t("lead")}
        <br />
        <span className="font-serif italic text-brand-text">{t("accent")}</span>
      </p>

      <div className="mt-8 flex justify-center">
        <Button size="lg" className="rounded-full px-6" render={<a href={DOWNLOAD_URL} />}>
          <Download data-icon="inline-start" />
          {t("cta")}
        </Button>
      </div>

      <p className="mt-5 font-mono text-xs text-muted-foreground">{t("finePrint")}</p>
    </section>
  );
}
