import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "@invisible-assistant/i18n";
import { Lock, Plus, Search } from "lucide-react";
import type { ProfileOperationResult, ProfileSummaryDto } from "@shared/types";
import { formatSessionDate } from "@renderer/features/home/session-meta";
import { Button } from "@renderer/ui/button";
import { TextField } from "@renderer/ui/text-field";
import { ProfileIconGlyph } from "./profile-icon";
import styles from "./profiles-sidebar.module.css";

export interface ProfileUsage {
  calls: number;
  lastAt: number | null;
}

export interface ProfilesSidebarProps {
  /** The quick-call profile is already filtered out by `useProfiles`. */
  profiles: ProfileSummaryDto[];
  loading: boolean;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
  onCreate: (name: string) => Promise<ProfileOperationResult<{ slug: string }>>;
  /** Open with the inline name field showing and focused. */
  startCreating?: boolean;
  usage: ReadonlyMap<string, ProfileUsage>;
}

/** The Profiles v2 left column: title, "+ New", hint, search, one row per profile. */
export function ProfilesSidebar({
  profiles,
  loading,
  selectedSlug,
  onSelect,
  onCreate,
  startCreating = false,
  usage,
}: ProfilesSidebarProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [composing, setComposing] = useState(startCreating);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (composing) nameInputRef.current?.focus();
  }, [composing]);

  const needle = query.trim().toLocaleLowerCase();
  const visible = needle
    ? profiles.filter((profile) => profile.name.toLocaleLowerCase().includes(needle))
    : profiles;

  const handleCreate = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    setCreating(true);
    setCreateError(null);
    const result = await onCreate(trimmed);
    setCreating(false);

    if (result.ok) {
      setName("");
      setComposing(false);
    } else {
      setCreateError(result.error.message);
    }
  };

  const metaFor = (profile: ProfileSummaryDto): string => {
    const stats = usage.get(profile.slug);
    const calls = stats?.calls ?? 0;
    if (calls === 0) return t("profiles.sidebarNotUsed");
    const parts = [t("profiles.sidebarCalls", { count: calls })];
    if (stats?.lastAt != null) {
      parts.push(t("profiles.sidebarLast", { when: formatSessionDate(locale, stats.lastAt) }));
    }
    if (profile.noteCount > 0) parts.push(t("profiles.sidebarFiles", { count: profile.noteCount }));
    return parts.join(" · ");
  };

  return (
    <aside className={styles.sidebar}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t("profiles.title")}</h1>
        <Button
          type="button"
          variant="ghost"
          className={styles.newButton}
          aria-expanded={composing}
          onClick={() => setComposing((open) => !open)}
        >
          <Plus className={styles.newIcon} aria-hidden="true" />
          {t("profiles.sidebarNew")}
        </Button>
      </div>
      <p className={styles.hint}>{t("profiles.sidebarHint")}</p>

      {composing && (
        <form className={styles.createForm} onSubmit={(event) => void handleCreate(event)}>
          <TextField
            ref={nameInputRef}
            placeholder={t("profiles.newProfilePlaceholder")}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={creating}>
            {t("profiles.newProfile")}
          </Button>
          {createError && <p className={styles.createError}>{createError}</p>}
        </form>
      )}

      <div className={styles.search}>
        <Search className={styles.searchIcon} aria-hidden="true" />
        <input
          type="search"
          className={styles.searchInput}
          placeholder={t("profiles.sidebarSearch")}
          aria-label={t("profiles.sidebarSearch")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      <div className={styles.rows}>
        {loading && profiles.length === 0 ? (
          <p className={styles.note}>{t("profiles.loading")}</p>
        ) : visible.length === 0 && needle ? (
          <p className={styles.note}>{t("profiles.sidebarNoMatch", { query: query.trim() })}</p>
        ) : (
          visible.map((profile) => {
            const selected = profile.slug === selectedSlug;
            return (
              <button
                key={profile.slug}
                type="button"
                className={[styles.row, selected && styles.rowSelected].filter(Boolean).join(" ")}
                aria-current={selected ? "true" : undefined}
                onClick={() => onSelect(profile.slug)}
              >
                <span className={styles.rowName}>
                  <ProfileIconGlyph icon={profile.icon} className={styles.rowIcon} />
                  <span className={styles.rowNameText}>{profile.name}</span>
                  {profile.confidential && (
                    <Lock
                      className={styles.lock}
                      role="img"
                      aria-label={t("profiles.confidentialBadge")}
                    />
                  )}
                </span>
                <span className={styles.rowMeta}>{metaFor(profile)}</span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
