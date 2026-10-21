import type { ReactNode } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import {
  isSelectable,
  NODE_STATUSES,
  type AnswerTier,
  type AnsweringTree,
  type TierNode,
} from "@shared/types";
import styles from "./tier-cards.module.css";

const TIER_BODY_KEY: Record<AnswerTier, MessageKey> = {
  CLOUD: "answering.tierCloudBody",
  LOCAL: "answering.tierLocalBody",
  BYOK: "answering.tierByokBody",
};

export interface TierCardsProps {
  tree: AnsweringTree;
  value: AnswerTier;
  onChange: (tier: AnswerTier) => void;
  /** What sits under a card's body: the model it runs, whether a key is saved, and so on. */
  statusLine: (tier: TierNode) => ReactNode;
  /** Which screen draws the cards; styles may differ per surface through `data-variant`. */
  variant: "settings" | "onboarding";
}

/**
 * One card per answering tier, in tree order, as a radio group. A coming-soon
 * tier is drawn disabled with a "Coming soon" tag, and its message is stated
 * once under the group. A `disabled` tier is not drawn at all (`status.ts`):
 * it is switched off, not announced.
 */
export function TierCards({ tree, value, onChange, statusLine, variant }: TierCardsProps) {
  const t = useTranslations();
  const drawn = tree.tiers.filter((tier) => tier.status !== NODE_STATUSES.disabled);
  const unavailable = drawn.filter((tier) => !isSelectable(tier.status));
  return (
    <div data-variant={variant}>
      <div className={styles.tiers} role="radiogroup" aria-label={t("answering.whereLabel")}>
        {drawn.map((tier) => {
          const selectable = isSelectable(tier.status);
          return (
            <button
              key={tier.id}
              type="button"
              role="radio"
              aria-checked={tier.id === value}
              disabled={!selectable}
              data-status={tier.status}
              data-testid={`tier-${tier.id.toLowerCase()}`}
              className={styles.tier}
              onClick={() => onChange(tier.id)}
            >
              <div className={styles.head}>
                <span className={styles.dot} aria-hidden="true" />
                {t(tier.labelKey as MessageKey)}
                {!selectable && <span className={styles.tag}>{t("common.comingSoon")}</span>}
              </div>
              <div className={styles.body}>{t(TIER_BODY_KEY[tier.id])}</div>
              <div className={styles.status}>{statusLine(tier)}</div>
            </button>
          );
        })}
      </div>
      {unavailable.map((tier) =>
        tier.messageKey === undefined ? null : (
          <p key={tier.id} className={styles.message}>
            {t(tier.messageKey as MessageKey)}
          </p>
        ),
      )}
    </div>
  );
}
