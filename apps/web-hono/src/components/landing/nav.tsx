import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@invisible-assistant/web-ui";
import { Download } from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { otherLocalePath } from "@/lib/locale-routing";
import { YuiMascot } from "./yui-mascot";

export function LandingNav({ pathname }: { pathname: string }) {
  const t = useTranslations("landing.nav");
  const tLang = useTranslations("language");
  const otherPath = otherLocalePath(pathname);
  const otherLabel = otherPath === "/es" ? "ES" : "EN";
  const otherAriaLabel = otherPath === "/es" ? tLang("es") : tLang("en");

  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-4 px-4 py-3">
        <a href="#top" className="flex items-center gap-2 font-semibold text-foreground">
          <YuiMascot size={28} />
          <span>{t("brand")}</span>
        </a>

        <nav
          aria-label={t("brand")}
          className="hidden items-center gap-1 rounded-full border border-border/60 bg-card px-1.5 py-1.5 text-sm text-muted-foreground md:flex"
        >
          <a href="#how-it-works" className="rounded-full px-3 py-1 hover:text-foreground">
            {t("linkHowItWorks")}
          </a>
          <a href="#privacy" className="rounded-full px-3 py-1 hover:text-foreground">
            {t("linkPrivacy")}
          </a>
          <a href="#download" className="rounded-full px-3 py-1 hover:text-foreground">
            {t("linkDownload")}
          </a>
        </nav>

        <div className="flex items-center gap-2">
          {/*
           * A plain hard navigation, not TanStack Router's <Link>: the three
           * locales are three separate prerendered documents (different
           * <html lang>, different hreflang canonical), not client-side
           * route transitions within one SPA shell, so a real page load is
           * the more honest model here.
           */}
          <a
            href={otherPath}
            aria-label={`${t("switchLocale")}: ${otherAriaLabel}`}
            className="rounded-full border border-border/60 px-2.5 py-1 font-mono text-xs text-muted-foreground hover:text-foreground"
          >
            {otherLabel}
          </a>
          <Button size="sm" className="rounded-full" render={<a href={DOWNLOAD_URL} />}>
            <Download data-icon="inline-start" />
            {t("cta")}
          </Button>
        </div>
      </div>
    </header>
  );
}
