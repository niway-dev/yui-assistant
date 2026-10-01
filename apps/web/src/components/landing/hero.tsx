import { useTranslations } from "@invisible-assistant/i18n";
import { Button } from "@invisible-assistant/web-ui";
import { Download } from "lucide-react";
import { DOWNLOAD_URL } from "@/config";
import { YuiMascot } from "./yui-mascot";

export function Hero() {
  const t = useTranslations("landing.hero");

  return (
    <section id="top" className="mx-auto max-w-[1100px] px-4 pt-16 pb-20 md:pt-24">
      <div className="grid gap-12 md:grid-cols-2 md:items-center">
        <div className="max-w-[840px]">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-border/60 bg-card px-3 py-1 font-mono text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-call" />
            {t("chip")}
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-foreground md:text-6xl">
            {t("headlineLine1")}
            <br />
            <span className="font-serif italic text-brand-text">{t("headlineAccent")}</span>
          </h1>

          <p className="mt-6 max-w-[520px] text-base text-muted-foreground">{t("body")}</p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button size="lg" className="rounded-full px-5" render={<a href={DOWNLOAD_URL} />}>
              <Download data-icon="inline-start" />
              {t("ctaPrimary")}
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="rounded-full px-5"
              render={<a href="#how-it-works" />}
            >
              {t("ctaSecondary")}
            </Button>
          </div>

          <p className="mt-5 font-mono text-xs text-muted-foreground">{t("finePrint")}</p>
        </div>

        <div aria-hidden="true" className="relative mx-auto w-full max-w-[460px]">
          {/* The mini widget pill: a live meter for each side of the call. */}
          <div className="flex w-fit items-center gap-3 rounded-full border border-border/60 bg-card px-3 py-1.5 font-mono text-xs text-muted-foreground shadow-sm">
            <span>{t("mockWidgetTime")}</span>
            <span className="flex items-center gap-1 text-brand-text">
              {t("mockYou")}
              <span className="flex gap-0.5">
                {[6, 10, 4].map((h, i) => (
                  <span
                    key={i}
                    className="yui-waveform-bar w-0.5 rounded-full bg-brand-text"
                    style={{ height: h, animationDelay: `${i * 120}ms` }}
                  />
                ))}
              </span>
            </span>
            <span className="flex items-center gap-1 text-call">
              {t("mockThem")}
              <span className="flex gap-0.5">
                {[4, 11, 7].map((h, i) => (
                  <span
                    key={i}
                    className="yui-waveform-bar w-0.5 rounded-full bg-call"
                    style={{ height: h, animationDelay: `${i * 160}ms` }}
                  />
                ))}
              </span>
            </span>
          </div>

          {/* The fake call window. */}
          <div className="mt-3 overflow-hidden rounded-2xl border border-border/60 bg-card shadow-lg">
            <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2">
              <span className="flex gap-1.5">
                <span className="size-2.5 rounded-full bg-[#ff5f56]" />
                <span className="size-2.5 rounded-full bg-[#ffbd2e]" />
                <span className="size-2.5 rounded-full bg-[#27c93f]" />
              </span>
              <span className="truncate text-xs text-muted-foreground">{t("mockCallTitle")}</span>
            </div>
            <div className="flex h-36 items-center justify-center bg-black/30">
              <span className="flex size-16 items-center justify-center rounded-full bg-teal-700 font-mono text-sm font-semibold text-white">
                {t("mockAvatarInitials")}
              </span>
            </div>
          </div>

          {/* The thread panel, overlapping the call window's bottom edge. */}
          <div className="relative -mt-10 ml-6 rounded-2xl border border-border/60 bg-popover p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-foreground">{t("mockThreadTitle")}</span>
              <span className="flex items-center gap-1 rounded-full bg-call/15 px-2 py-0.5 font-mono text-[10px] text-call">
                <span className="size-1.5 rounded-full bg-call" />
                {t("mockThreadStatus")}
              </span>
            </div>
            <div className="mt-3 space-y-2 text-sm">
              <p>
                <span className="font-mono text-[10px] text-call">{t("mockMarinaLabel")}</span>
                <br />
                {t("mockMarinaLine")}
              </p>
              <p>
                <span className="font-mono text-[10px] text-brand-text">{t("mockYouLabel")}</span>
                <br />
                {t("mockYouLine")}
              </p>
            </div>
            <YuiMascot size={40} className="absolute -top-5 -right-3" />
          </div>
        </div>
      </div>
    </section>
  );
}
