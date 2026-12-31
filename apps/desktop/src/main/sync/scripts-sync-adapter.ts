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
import { hashSyncContent } from "@invisible-assistant/overlay-core/sync-protocol";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";

export interface ScriptSyncFile {
  filename: string;
  content: string;
}

export interface ScriptsSyncAdapter {
  list(): Promise<ScriptSyncFile[]>;
  write(filename: string, content: string, expectedLocalHash: string | null): Promise<void>;
  remove(filename: string, expectedLocalHash: string | null): Promise<void>;
  rename(
    from: string,
    to: string,
    content: string,
    expectedLocalHash: string | null,
  ): Promise<void>;
}

function assertFilename(filename: string): void {
  if (!isValidScriptFilename(filename)) {
    throw new Error(`sync scripts adapter: invalid script filename ${JSON.stringify(filename)}`);
  }
}

function assertUnchanged(
  filename: string,
  current: { content: string; revision: string } | null,
  expectedLocalHash: string | null,
): void {
  if (expectedLocalHash === null) {
    if (current !== null) {
      throw new Error(`sync scripts adapter: ${filename} appeared during sync`);
    }
    return;
  }
  if (current === null || hashSyncContent(current.content) !== expectedLocalHash) {
    throw new Error(`sync scripts adapter: ${filename} changed during sync`);
  }
}

export function createScriptsSyncAdapter(scriptsRoot: string): ScriptsSyncAdapter {
  return {
    async list(): Promise<ScriptSyncFile[]> {
      const scripts = await listScripts(scriptsRoot);
      return scripts.map((script) => ({ filename: script.filename, content: script.content }));
    },

    async write(
      filename: string,
      content: string,
      expectedLocalHash: string | null,
    ): Promise<void> {
      assertFilename(filename);
      await withScriptsLock(scriptsRoot, async () => {
        const path = join(scriptsRoot, filename);
        const current = await readRevisioned(path);
        assertUnchanged(filename, current, expectedLocalHash);
        await writeAtomicRevisioned(path, content, current?.revision ?? null);
      });
    },

    async remove(filename: string, expectedLocalHash: string | null): Promise<void> {
      assertFilename(filename);
      await withScriptsLock(scriptsRoot, async () => {
        const path = join(scriptsRoot, filename);
        const current = await readRevisioned(path);
        assertUnchanged(filename, current, expectedLocalHash);
        await rm(path, { force: true });
      });
    },

    async rename(
      from: string,
      to: string,
      content: string,
      expectedLocalHash: string | null,
    ): Promise<void> {
      assertFilename(from);
      assertFilename(to);
      await withScriptsLock(scriptsRoot, async () => {
        const fromPath = join(scriptsRoot, from);
        const toPath = join(scriptsRoot, to);
        if (from === to) {
          const current = await readRevisioned(fromPath);
          assertUnchanged(from, current, expectedLocalHash);
          await writeAtomicRevisioned(fromPath, content, current?.revision ?? null);
          return;
        }
        const current = await readRevisioned(fromPath);
        assertUnchanged(from, current, expectedLocalHash);
        if (from.toLowerCase() === to.toLowerCase()) {
          // Case-only rename on macOS: rewrite the existing file and rename in
          // place so the two paths never look like delete + create.
          if (current) {
            await writeAtomicRevisioned(fromPath, content, current.revision);
            await rename(fromPath, toPath);
            return;
          }
          const target = await readRevisioned(toPath);
          if (target) {
            throw new Error(`sync scripts adapter: ${to} appeared during sync`);
          }
          await writeAtomicRevisioned(toPath, content, null);
          return;
        }
        const target = await readRevisioned(toPath);
        if (target) {
          throw new Error(
            `sync scripts adapter: ${to} exists; refusing to overwrite during rename`,
          );
        }
        await writeAtomicRevisioned(toPath, content, null);
        if (current) await rm(fromPath, { force: true });
      });
    },
  };
}
