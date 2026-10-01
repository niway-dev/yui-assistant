import { useTranslations } from "@invisible-assistant/i18n";
import { Eyebrow } from "./eyebrow";
import { YuiMascot } from "./yui-mascot";
import { useReveal } from "./use-reveal";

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
  const { ref, state } = useReveal<HTMLDivElement>();

  return (
    <section className="mx-auto max-w-[1100px] px-4 py-16 md:py-24">
      <div className="mx-auto max-w-[640px] text-center">
        <Eyebrow color="grey">{t("eyebrow")}</Eyebrow>
        <h2 className="mt-3 text-3xl font-bold tracking-tight text-foreground md:text-4xl">
          {t("headlineLead")}
          <br />
          <span className="font-serif italic text-brand-text">{t("headlineAccent")}</span>
        </h2>
        <p className="mt-4 text-base text-muted-foreground">{t("body")}</p>
      </div>

      <div
        ref={ref}
        data-reveal={state}
        className="mx-auto mt-10 grid max-w-[900px] gap-6 md:grid-cols-2"
      >
        <div className="rounded-2xl border border-success/40 bg-card p-4" aria-hidden="true">
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t("themPanelTitle")}</p>
          <div className="relative flex h-28 items-center justify-center rounded-lg bg-black/30">
            <span className="flex size-12 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-semibold text-white">
              MR
            </span>
            <span className="absolute bottom-2 left-2 rounded-full bg-success/15 px-2 py-0.5 font-mono text-[10px] text-success">
              {t("themPanelBadge")}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-success/40 bg-card p-4" aria-hidden="true">
          <p className="mb-2 text-xs font-medium text-muted-foreground">{t("youPanelTitle")}</p>
          <div className="relative flex h-28 items-center justify-center rounded-lg bg-black/30">
            <span className="flex size-12 items-center justify-center rounded-full bg-teal-700 font-mono text-xs font-semibold text-white">
              MR
            </span>
            <span className="absolute top-2 left-2 rounded-full border border-border/60 bg-card px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
              {t("widgetTime")}
            </span>
            <YuiMascot size={28} className="absolute right-2 bottom-2" />
          </div>
        </div>
      </div>
    </section>
  );
}
