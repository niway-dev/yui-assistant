import { useTranslations } from "@invisible-assistant/i18n";
import { Cast, Eye } from "lucide-react";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";

/**
 * "Stay outside your screen capture at the system level" is the central
 * promise of this section, and issue #86 flags it as unverified on macOS 15+:
 * since macOS 15, ScreenCaptureKit captures the composited framebuffer and
 * ignores `setContentProtection` / `NSWindow.sharingType`
 * (electron/electron#48258, tauri-apps/tauri#14200). Meeting apps that share
 * through ScreenCaptureKit may show the windows regardless of this setting.
 *
 * Claim pending verification on macOS 15+ (ScreenCaptureKit ignores content
 * protection; see issue #86). The copy below ships as designed anyway —
 * owner-approved, pending that real test matrix — but this comment is the
 * marker to revisit before it's treated as a settled claim.
 */
export function InvisibleSection() {
  const t = useTranslations("landing.invisible");

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-20 md:py-28">
      <div className="mx-auto max-w-[640px] text-center">
        <Eyebrow color="grey">{t("eyebrow")}</Eyebrow>
        <h2 className="mt-3 text-3xl font-bold tracking-[-0.035em] leading-[1.05] text-foreground md:text-6xl">
          {t("headlineLead")}
          <br />
          <span className="font-serif italic text-brand-text">{t("headlineAccent")}</span>
        </h2>
        <p className="mt-4 text-base text-muted-foreground">{t("body")}</p>
      </div>

      <div className="reveal mx-auto mt-10 grid max-w-[900px] gap-6 md:grid-cols-2">
        {/* What they see: the shared screen. Only this panel gets the green
           border — it is the one honest boundary in the mock, the system's
           own screen-capture edge. */}
        <div className="rounded-2xl border border-success/50 bg-card p-4" aria-hidden="true">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Cast className="size-3.5" />
            {t("themPanelTitle")}
          </p>
          <div className="relative rounded-lg bg-black/30 p-3">
            <span className="absolute top-2 left-1/2 -translate-x-1/2 rounded-full bg-success/15 px-2 py-0.5 font-mono text-[10px] whitespace-nowrap text-success">
              {t("themPanelBadge")}
            </span>
            <div className="grid grid-cols-2 gap-2 pt-6">
              <span className="flex h-16 items-center justify-center rounded-md bg-white/5">
                <span className="flex size-10 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-semibold text-white">
                  MR
                </span>
              </span>
              <span className="flex h-16 items-center justify-center rounded-md bg-white/5">
                <span className="flex size-10 items-center justify-center rounded-full bg-brand-text/30 font-mono text-xs font-semibold text-white">
                  {t("youTileLabel")}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* What you see: the same call, plus the widget and the Yui panel —
           a normal, subtle border, same as every other card on the page. */}
        <div className="rounded-2xl border border-border/60 bg-card p-4" aria-hidden="true">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Eye className="size-3.5" />
            {t("youPanelTitle")}
          </p>
          <div className="relative flex gap-2">
            <div className="relative flex h-28 flex-1 items-center justify-center rounded-lg bg-black/30">
              <span className="flex size-12 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-semibold text-white">
                MR
              </span>
              <span className="absolute top-2 left-2 rounded-full border border-border/60 bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                {t("widgetTime")}
              </span>
            </div>
            {/* The Yui panel overlay: placeholder lines, a cyan accent
               line, an input bar — the assistant panel this product adds
               on top, which stays off the shared screen. */}
            <div className="relative flex w-24 shrink-0 flex-col gap-1.5 rounded-lg border border-border/60 bg-popover p-2">
              <span className="h-1 w-3/4 rounded-full bg-call" />
              <span className="h-1 w-full rounded-full bg-white/15" />
              <span className="h-1 w-2/3 rounded-full bg-white/15" />
              <span className="h-1 w-full rounded-full bg-white/15" />
              <span className="mt-auto h-3 w-full rounded-full border border-border/60 bg-black/30" />
              <YuiMascot size={24} className="absolute -top-3 -right-2" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
