import { useTranslations } from "@invisible-assistant/i18n";

export function LandingFooter() {
  const t = useTranslations("landing.footer");

  return (
    <footer className="mx-auto max-w-[1100px] px-4 py-8">
      <div className="flex flex-col items-center justify-between gap-3 border-t border-border/60 pt-6 text-sm text-muted-foreground md:flex-row">
        <span className="font-semibold text-foreground">{t("brand")}</span>
        <a href="#privacy" className="hover:text-foreground">
          {t("privacy")}
        </a>
        <span>{t("copyright")}</span>
      </div>
    </footer>
  );
}
