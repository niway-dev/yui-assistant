/**
 * The one desktop module outside `scripts.ipc.ts` allowed to import the
 * scripts store (ADR-0090's import-boundary test allowlists it explicitly).
 * It coordinates sync reads and writes through `withScriptsLock` so a sync
 * write and an open editor's save never race on the same folder.
 */

import {
  readRevisioned,
  writeAtomicRevisioned,
} from "@invisible-assistant/overlay-core/atomic-file";
import {
  isValidScriptFilename,
  listScripts,
  withScriptsLock,
} from "@invisible-assistant/overlay-core/scripts";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";

export interface ScriptSyncFile {
  filename: string;
  content: string;
}

export interface ScriptsSyncAdapter {
  list(): Promise<ScriptSyncFile[]>;
  write(filename: string, content: string): Promise<void>;
  remove(filename: string): Promise<void>;
  rename(from: string, to: string, content: string): Promise<void>;
}

function assertFilename(filename: string): void {
  if (!isValidScriptFilename(filename)) {
    throw new Error(`sync scripts adapter: invalid script filename ${JSON.stringify(filename)}`);
  }
}

export function createScriptsSyncAdapter(scriptsRoot: string): ScriptsSyncAdapter {
  return {
    async list(): Promise<ScriptSyncFile[]> {
      const scripts = await listScripts(scriptsRoot);
      return scripts.map((script) => ({ filename: script.filename, content: script.content }));
    },

    async write(filename: string, content: string): Promise<void> {
      assertFilename(filename);
      await withScriptsLock(scriptsRoot, async () => {
        const path = join(scriptsRoot, filename);
        const current = await readRevisioned(path);
        await writeAtomicRevisioned(path, content, current?.revision ?? null);
      });
    },

    async remove(filename: string): Promise<void> {
      assertFilename(filename);
      await withScriptsLock(scriptsRoot, async () => {
        await rm(join(scriptsRoot, filename), { force: true });
      });
    },

    async rename(from: string, to: string, content: string): Promise<void> {
      assertFilename(from);
      assertFilename(to);
      await withScriptsLock(scriptsRoot, async () => {
        const fromPath = join(scriptsRoot, from);
        const toPath = join(scriptsRoot, to);
        if (from === to) {
          const current = await readRevisioned(fromPath);
          await writeAtomicRevisioned(fromPath, content, current?.revision ?? null);
          return;
        }
        if (from.toLowerCase() === to.toLowerCase()) {
          // Case-only rename on macOS: rewrite the existing file and rename in
          // place so the two paths never look like delete + create.
          const current = await readRevisioned(fromPath);
          if (current) {
            await writeAtomicRevisioned(fromPath, content, current.revision);
            await rename(fromPath, toPath);
            return;
          }
          const target = await readRevisioned(toPath);
          await writeAtomicRevisioned(toPath, content, target?.revision ?? null);
          return;
        }
        const target = await readRevisioned(toPath);
        if (target) {
          await writeAtomicRevisioned(toPath, content, target.revision);
        } else {
          await writeAtomicRevisioned(toPath, content, null);
        }
        await rm(fromPath, { force: true });
      });
    },
  };
}
