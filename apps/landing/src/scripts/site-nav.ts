/**
 * The landing's only page-level JavaScript (plain DOM, no React): the mobile
 * menu toggle and the language switch that keeps the URL hash. It finds the
 * markup `SiteShell` renders by `data-` attributes, and does nothing when
 * they are absent.
 */
import { otherLocalePath } from "@/lib/locale-routing";

export function initSiteNav(root: Document = document): void {
  const button = root.querySelector<HTMLButtonElement>("[data-menu-toggle]");
  const panel = root.querySelector<HTMLElement>("[data-menu-panel]");

  if (button && panel) {
    const setOpen = (open: boolean) => {
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute(
        "aria-label",
        (open ? button.dataset.labelClose : button.dataset.labelOpen) ?? "",
      );
      panel.hidden = !open;
    };
    const isOpen = () => button.getAttribute("aria-expanded") === "true";

    button.addEventListener("click", () => setOpen(!isOpen()));
    panel.addEventListener("click", (event) => {
      if ((event.target as Element).closest("a")) setOpen(false);
    });
    root.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isOpen()) setOpen(false);
    });
  }

  // The prerendered href already preserves the page; on click, also carry
  // the section the visitor is reading (every section ID exists in both
  // locales of a page).
  const localeSwitch = root.querySelector<HTMLAnchorElement>("[data-locale-switch]");
  localeSwitch?.addEventListener("click", () => {
    localeSwitch.href = otherLocalePath(window.location.pathname, window.location.hash);
  });
}

if (typeof document !== "undefined") initSiteNav();
