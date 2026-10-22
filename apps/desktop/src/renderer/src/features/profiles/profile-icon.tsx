import type { MessageKey } from "@invisible-assistant/i18n";
import {
  Briefcase,
  Code,
  Folder,
  GraduationCap,
  Handshake,
  MessageCircle,
  Presentation,
  Users,
  type LucideIcon,
} from "lucide-react";
import { type ProfileIcon, profileIconFor } from "@shared/types";

/**
 * The lucide glyph for each catalog value (`PROFILE_ICONS`, `@shared/types`)
 * and the name the editor's picker announces it by. One map, read by Home's
 * profile cards, the Profiles list and the editor's icon picker, so a profile
 * looks the same everywhere it appears.
 */
export const PROFILE_ICON_GLYPHS: Record<ProfileIcon, { icon: LucideIcon; labelKey: MessageKey }> =
  {
    folder: { icon: Folder, labelKey: "profiles.iconFolder" },
    users: { icon: Users, labelKey: "profiles.iconUsers" },
    briefcase: { icon: Briefcase, labelKey: "profiles.iconBriefcase" },
    "graduation-cap": { icon: GraduationCap, labelKey: "profiles.iconGraduationCap" },
    presentation: { icon: Presentation, labelKey: "profiles.iconPresentation" },
    handshake: { icon: Handshake, labelKey: "profiles.iconHandshake" },
    "message-circle": { icon: MessageCircle, labelKey: "profiles.iconMessageCircle" },
    code: { icon: Code, labelKey: "profiles.iconCode" },
  };

/**
 * A profile's icon, drawn from whatever `profile.md` stores: a value outside
 * the catalog (hand-edited, or from a newer build) falls back to the default
 * glyph rather than an empty tile. Decorative: the name beside it is the label.
 */
export function ProfileIconGlyph({
  icon,
  className,
}: {
  icon: string | undefined;
  className?: string;
}) {
  const resolved = profileIconFor(icon);
  const Glyph = PROFILE_ICON_GLYPHS[resolved].icon;
  return <Glyph className={className} data-profile-icon={resolved} aria-hidden="true" />;
}
