import { type ReactNode, useState } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { CircleCheck, Plus, Search, Zap } from "lucide-react";
import type { ProfileSummaryDto } from "@shared/types";
import { ProfileIconGlyph } from "@renderer/features/profiles/profile-icon";
import { Button } from "@renderer/ui/button";
import styles from "./profile-picker.module.css";

/** Past this many profiles the cards become a searchable list. */
export const LIST_THRESHOLD = 3;
/** The grid is four columns wide; the "New profile" card fills what the others leave. */
const GRID_COLUMNS = 4;

/** Selection is a profile slug, or `"quick"` for the profile-less quick call. */
export const QUICK_SELECTION = "quick";

export interface ProfilePickerProps {
  /** Already ordered most recent first. */
  profiles: ProfileSummaryDto[];
  /** slug -> preformatted "last call" text, absent when never used. */
  lastUsedText: ReadonlyMap<string, string>;
  selected: string;
  onSelect: (selection: string) => void;
  onCreateProfile: () => void;
}

/**
 * Home's "who are you meeting" picker (design screens 3f-3h): no profiles shows
 * the quick call with a way to create the first profile; up to three profiles
 * are cards; more than three are a searchable list, quick call first.
 */
export function ProfilePicker(props: ProfilePickerProps) {
  const { profiles } = props;
  if (profiles.length === 0) return <EmptyPicker {...props} />;
  if (profiles.length > LIST_THRESHOLD) return <ProfileList {...props} />;
  return <ProfileGrid {...props} />;
}

function EmptyPicker({ selected, onSelect, onCreateProfile }: ProfilePickerProps) {
  const t = useTranslations();
  return (
    <div className={styles.emptyQuick} aria-label={t("home.profilesPicker")} role="group">
      <button
        type="button"
        className={styles.quickPlain}
        aria-pressed={selected === QUICK_SELECTION}
        onClick={() => onSelect(QUICK_SELECTION)}
      >
        <strong>{t("home.quickCall")}</strong>
        <span>{t("home.quickCallEmpty")}</span>
      </button>
      <Button type="button" variant="secondary" onClick={onCreateProfile}>
        <Plus className={styles.icon} aria-hidden="true" />
        {t("home.createFirstProfile")}
      </Button>
    </div>
  );
}

function ProfileGrid({
  profiles,
  lastUsedText,
  selected,
  onSelect,
  onCreateProfile,
}: ProfilePickerProps) {
  const t = useTranslations();
  const used = profiles.length + 1; // the profiles plus the quick call card
  const showNew = profiles.length < LIST_THRESHOLD;
  return (
    <div className={styles.grid} role="group" aria-label={t("home.profilesPicker")}>
      {profiles.map((profile) => (
        <button
          key={profile.slug}
          type="button"
          className={styles.card}
          aria-pressed={selected === profile.slug}
          onClick={() => onSelect(profile.slug)}
        >
          <span className={styles.cardTop}>
            {/* The profile's own glyph (`icon:` in profile.md), the design's
                icon tile: inverted on the selected card. */}
            <span className={styles.cardIcon}>
              <ProfileIconGlyph icon={profile.icon} className={styles.icon} />
            </span>
            <span className={styles.cardTopEnd}>
              {profile.confidential && (
                <span className={styles.chip}>{t("profiles.confidentialBadge")}</span>
              )}
              {selected === profile.slug && (
                <CircleCheck className={styles.check} aria-hidden="true" />
              )}
            </span>
          </span>
          <span className={styles.cardName}>{profile.name}</span>
          <span className={styles.cardMeta}>
            {lastUsedText.get(profile.slug) ?? t("home.neverUsed")}
          </span>
        </button>
      ))}
      <button
        type="button"
        className={styles.card}
        aria-pressed={selected === QUICK_SELECTION}
        onClick={() => onSelect(QUICK_SELECTION)}
      >
        <span className={styles.cardTop}>
          <span className={styles.cardIcon}>
            <Zap className={styles.icon} aria-hidden="true" />
          </span>
          {selected === QUICK_SELECTION && (
            <CircleCheck className={styles.check} aria-hidden="true" />
          )}
        </span>
        <span className={styles.cardName}>{t("home.quickCall")}</span>
        <span className={styles.cardMeta}>{t("home.quickCallRow")}</span>
      </button>
      {showNew && (
        <button
          type="button"
          className={`${styles.card} ${styles.newCard}`}
          style={{ gridColumn: `span ${GRID_COLUMNS - used}` }}
          onClick={onCreateProfile}
        >
          <span className={styles.cardTop}>
            <span className={styles.cardIcon}>
              <Plus className={styles.icon} aria-hidden="true" />
            </span>
          </span>
          <span className={styles.cardName}>{t("home.newProfileCard")}</span>
          <span className={styles.cardHint}>{t("home.newProfileCardHint")}</span>
        </button>
      )}
    </div>
  );
}

function ProfileList({ profiles, lastUsedText, selected, onSelect }: ProfilePickerProps) {
  const t = useTranslations();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  // "Kind" is whatever a profile says about itself today: its name, or that it is confidential.
  const confidential = t("profiles.confidentialBadge").toLowerCase();
  const filtered = profiles.filter(
    (profile) =>
      needle === "" ||
      profile.name.toLowerCase().includes(needle) ||
      (profile.confidential && confidential.includes(needle)),
  );

  const row = (
    key: string,
    value: string,
    glyph: ReactNode,
    name: string,
    detail: string,
    last: string,
  ) => (
    <li key={key}>
      <button
        type="button"
        className={styles.row}
        aria-pressed={selected === value}
        onClick={() => onSelect(value)}
      >
        <span className={styles.rowIcon}>{glyph}</span>
        <span className={styles.rowName}>{name}</span>
        <span className={styles.rowDetail}>{detail}</span>
        <span className={styles.rowLast}>{last}</span>
        <CircleCheck
          className={styles.check}
          style={{ visibility: selected === value ? "visible" : "hidden" }}
          aria-hidden="true"
        />
      </button>
    </li>
  );

  return (
    <div className={styles.list} role="group" aria-label={t("home.profilesPicker")}>
      <div className={styles.listHeader}>
        <label className={styles.search}>
          <Search className={styles.icon} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={t("home.searchProfiles")}
            aria-label={t("home.searchProfiles")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <span className={styles.count}>{t("home.profileCount", { count: profiles.length })}</span>
      </div>
      <ul className={styles.rows}>
        {needle === "" &&
          row(
            "quick",
            QUICK_SELECTION,
            <Zap className={styles.icon} aria-hidden="true" />,
            t("home.quickCall"),
            t("home.quickCallRow"),
            "",
          )}
        {filtered.map((profile) =>
          row(
            profile.slug,
            profile.slug,
            <ProfileIconGlyph icon={profile.icon} className={styles.icon} />,
            profile.name,
            profile.confidential ? t("profiles.confidentialBadge") : "",
            lastUsedText.get(profile.slug) ?? "",
          ),
        )}
      </ul>
      {needle !== "" && filtered.length === 0 && (
        <p className={styles.noMatch}>{t("home.noProfileMatch")}</p>
      )}
    </div>
  );
}
