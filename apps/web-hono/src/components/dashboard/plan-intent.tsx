import { useEffect, useRef } from "react";
import { useAccount, useSelectPlan, type PlanKind } from "@/lib/account";

/**
 * Applies a plan chosen before sign-in (`?plan=`) exactly once, and only when
 * the account has no plan yet. Calls `onHandled` once the intent was applied or
 * ignored so the caller can strip the param from the URL. Renders nothing.
 */
export function PlanIntent({ intent, onHandled }: { intent?: PlanKind; onHandled: () => void }) {
  const account = useAccount();
  const selectPlan = useSelectPlan();
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current || !intent || !account.data) return;
    handled.current = true;
    if (account.data.plan === null) {
      selectPlan.mutate({ kind: intent }, { onSettled: () => onHandled() });
    } else {
      onHandled();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent, account.data]);

  return null;
}
