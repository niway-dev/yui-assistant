import { useCallback, useState, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import type { ScriptDto } from "@shared/types";
import { ConfirmDialog } from "@renderer/features/profiles/confirm-dialog";
import { ScriptDialog } from "./script-dialog";

type Open =
  | { kind: "new" }
  | { kind: "edit"; script: ScriptDto }
  | { kind: "delete"; script: ScriptDto };

export interface ScriptActions {
  openNew(): void;
  openEdit(script: ScriptDto): void;
  openDelete(script: ScriptDto): void;
  /** The open dialog, if any; render it once, anywhere inside the host. */
  dialogs: ReactNode;
  /** The last delete failure, for the host to show; cleared by the next action. */
  error: string | null;
}

/**
 * New, Edit and Delete for scripts, shared by the panel's Script tab and the
 * main window's Scripts screen so both use the same dialog and the same
 * in-DOM confirmation (ADR-0073). Every list refreshes itself from
 * `scripts:changed`; `onSaved` lets the host select what was just saved and
 * `onDeleted` lets it drop a selection that no longer exists.
 */
export function useScriptActions(options: {
  onSaved?: (script: ScriptDto) => void;
  onDeleted?: (filename: string) => void;
}): ScriptActions {
  const t = useTranslations();
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { onSaved, onDeleted } = options;

  const openNew = useCallback(() => {
    setError(null);
    setOpen({ kind: "new" });
  }, []);
  const openEdit = useCallback((script: ScriptDto) => {
    setError(null);
    setOpen({ kind: "edit", script });
  }, []);
  const openDelete = useCallback((script: ScriptDto) => {
    setError(null);
    setOpen({ kind: "delete", script });
  }, []);
  const close = useCallback(() => setOpen(null), []);

  let dialogs: ReactNode = null;
  if (open?.kind === "delete") {
    const { script } = open;
    dialogs = (
      <ConfirmDialog
        title={t("scripts.deleteTitle", { title: script.title })}
        description={t("scripts.deleteBody")}
        confirmLabel={t("scripts.delete")}
        onCancel={close}
        onConfirm={() => {
          setOpen(null);
          void window.api.scripts
            .delete({ filename: script.filename, confirmed: true })
            .then((result) => {
              if (result.ok) onDeleted?.(script.filename);
              else setError(t("scripts.deleteFailed", { message: result.error.message }));
            });
        }}
      />
    );
  } else if (open) {
    dialogs = (
      <ScriptDialog
        script={open.kind === "edit" ? open.script : null}
        onCancel={close}
        onSaved={(script) => {
          setOpen(null);
          onSaved?.(script);
        }}
      />
    );
  }

  return { openNew, openEdit, openDelete, dialogs, error };
}
