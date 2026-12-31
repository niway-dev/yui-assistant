import { describe, expect, it } from "vitest";
import { defaultSeedProfileContent, DEFAULT_PROFILE_SEEDS } from "./bootstrap";
import {
  hashSyncContent,
  isConfidentialContent,
  isUntouchedSeedDocument,
  isValidSyncDocId,
  isValidSyncPath,
  planSync,
  resolveScriptDocIds,
  type SyncBaseState,
  type SyncDocumentState,
  type SyncRemoteDocument,
} from "./sync-protocol";

function local(
  docId: string,
  kind: SyncDocumentState["kind"],
  path: string,
  content: string,
): SyncDocumentState {
  return { docId, kind, path, content, contentHash: hashSyncContent(content) };
}

function remote(
  doc: SyncDocumentState,
  serverSeq: number,
  deletedAt: number | null = null,
): SyncRemoteDocument {
  return { ...doc, serverSeq, deletedAt };
}

function baseOf(doc: SyncDocumentState, serverSeq = 1): SyncBaseState {
  return {
    docId: doc.docId,
    kind: doc.kind,
    path: doc.path,
    contentHash: doc.contentHash,
    serverSeq,
  };
}

describe("fail-closed confidential parser", () => {
  it.each([
    "---\nname: Interview\nconfidential: false\n---\nbody",
    "---\nname: Interview\nconfidential: FALSE\n---\nbody",
    "---\nname: Interview\nconfidential: false\r\n---\r\nbody",
    "plain markdown without frontmatter",
  ])("treats %j as not confidential", (raw) => {
    expect(isConfidentialContent(raw)).toBe(false);
  });

  it.each([
    "---\nname: Interview\nconfidential: true\n---\nbody",
    "---\nname: Interview\nconfidential: yes\n---\nbody",
    "---\nname: Interview\nconfidential: 1\n---\nbody",
    "---\nname: Interview\nconfidential:\n---\nbody",
    "---\nname: Interview\nconfidential: maybe\n---\nbody",
    "---\nname: Interview\nconfidential: false\nconfidential: true\n---\nbody",
    "---\nname: Interview\nconfidential true\n---\nbody",
    "---\nname: Interview\nconfidential: false\nbody without closing fence",
    "---\nname: Interview\n--- extra\nbody",
    "\uFEFF---\nname: Interview\nconfidential: yes\n---\nbody",
  ])("treats %j as confidential", (raw) => {
    expect(isConfidentialContent(raw)).toBe(true);
  });
});

describe("sync path validation", () => {
  it("accepts valid profile, checklist, note and script paths", () => {
    expect(isValidSyncPath("profile", "profiles/interview/profile.md")).toBe(true);
    expect(isValidSyncPath("checklist", "profiles/interview/checklist.md")).toBe(true);
    expect(isValidSyncPath("note", "profiles/interview/context/my CV.md")).toBe(true);
    expect(isValidSyncPath("script", "scripts/My Script.md")).toBe(true);
    expect(isValidSyncDocId("note:interview:my CV.md")).toBe(true);
  });

  it("rejects traversal, wrong kinds and malformed names", () => {
    for (const bad of [
      "profiles/../etc/profile.md",
      "profiles/interview/context/../secret.md",
      "/profiles/interview/profile.md",
      "profiles/interview/profile.txt",
      "profiles/interview/context/.hidden.md",
      "scripts/../escape.md",
      "scripts/.recent.json",
    ]) {
      expect(
        isValidSyncPath("profile", bad) ||
          isValidSyncPath("checklist", bad) ||
          isValidSyncPath("note", bad) ||
          isValidSyncPath("script", bad),
        bad,
      ).toBe(false);
    }
    expect(isValidSyncPath("profile", "profiles/interview/checklist.md")).toBe(false);
    expect(isValidSyncPath("note", "profiles/interview/context/sub/note.md")).toBe(false);
    for (const bad of ["../x", "a/b", "", ".", ".."]) {
      expect(isValidSyncDocId(bad), bad).toBe(false);
    }
  });
});

describe("planSync", () => {
  it("pushes a new local document and applies a new remote one", () => {
    const localDoc = local(
      "profile:interview",
      "profile",
      "profiles/interview/profile.md",
      "local",
    );
    const remoteDoc = local("profile:meeting", "profile", "profiles/meeting/profile.md", "remote");

    const plan = planSync({
      local: [localDoc],
      remote: [remote(remoteDoc, 4)],
      base: [],
      exclusions: [],
    });

    expect(plan.pushChanges).toEqual([
      expect.objectContaining({
        docId: "profile:interview",
        contentHash: localDoc.contentHash,
        baseHash: null,
        deleted: false,
      }),
    ]);
    expect(plan.remoteActions).toEqual([
      expect.objectContaining({
        type: "write",
        docId: "profile:meeting",
        content: "remote",
        serverSeq: 4,
      }),
    ]);
    expect(plan.conflicts).toEqual([]);
  });

  it("creates a conflict when both sides changed since the base", () => {
    const baseDoc = local("profile:interview", "profile", "profiles/interview/profile.md", "base");
    const localDoc = local("profile:interview", "profile", "profiles/interview/profile.md", "mine");
    const remoteDoc = remote(
      local("profile:interview", "profile", "profiles/interview/profile.md", "theirs"),
      2,
    );

    const plan = planSync({
      local: [localDoc],
      remote: [remoteDoc],
      base: [baseOf(baseDoc)],
      exclusions: [],
    });

    expect(plan.pushChanges).toEqual([]);
    expect(plan.remoteActions).toEqual([]);
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({
      docId: "profile:interview",
      localContent: "mine",
      remoteContent: "theirs",
    });
  });

  it("silently adopts an untouched seed instead of creating a conflict", () => {
    const seedContent = defaultSeedProfileContent("interview")!;
    const localSeed = local(
      "profile:interview",
      "profile",
      "profiles/interview/profile.md",
      seedContent,
    );
    const remoteEdited = remote(
      local("profile:interview", "profile", "profiles/interview/profile.md", "edited elsewhere"),
      3,
    );
    const plan = planSync({
      local: [localSeed],
      remote: [remoteEdited],
      base: [],
      exclusions: [],
    });
    expect(plan.conflicts).toEqual([]);
    expect(plan.pushChanges).toEqual([]);
    expect(plan.remoteActions[0]).toMatchObject({
      type: "write",
      content: "edited elsewhere",
    });
    expect(isUntouchedSeedDocument("profile:interview", seedContent)).toBe(true);
    expect(isUntouchedSeedDocument("checklist:interview", "")).toBe(true);
    expect(isUntouchedSeedDocument("profile:meeting", "changed")).toBe(false);
  });

  it("pushes the edited local side over an untouched remote seed", () => {
    const seedContent = defaultSeedProfileContent("meeting")!;
    const localEdited = local("profile:meeting", "profile", "profiles/meeting/profile.md", "mine");
    const remoteSeed = remote(
      local("profile:meeting", "profile", "profiles/meeting/profile.md", seedContent),
      2,
    );
    const plan = planSync({
      local: [localEdited],
      remote: [remoteSeed],
      base: [],
      exclusions: [],
    });
    expect(plan.conflicts).toEqual([]);
    expect(plan.pushChanges).toEqual([
      expect.objectContaining({
        docId: "profile:meeting",
        content: "mine",
        baseHash: remoteSeed.contentHash,
      }),
    ]);
  });

  it("never uploads a confidential profile and asks for an exclusion purge", () => {
    const secret = local(
      "profile:secret",
      "profile",
      "profiles/secret/profile.md",
      "---\nname: Secret\nconfidential: yes\n---\nsecret body",
    );
    const secretNote = local("note:secret:cv.md", "note", "profiles/secret/context/cv.md", "CV");
    const remoteSecret = remote(secret, 2);
    const plan = planSync({
      local: [secret, secretNote],
      remote: [remoteSecret],
      base: [],
      exclusions: [],
    });
    expect(plan.pushChanges).toEqual([]);
    expect(plan.remoteActions).toEqual([]);
    expect(plan.exclusions).toEqual([{ scope: "profile", key: "secret" }]);
  });

  it("skips an excluded profile on a second Mac without a delete action", () => {
    const localDoc = local(
      "profile:secret",
      "profile",
      "profiles/secret/profile.md",
      "---\nname: Secret\nconfidential: false\n---\nlocal copy",
    );
    const base = baseOf(localDoc);
    const plan = planSync({
      local: [localDoc],
      remote: [],
      base: [base],
      exclusions: [{ scope: "profile", key: "secret", excludedAt: 1 }],
    });
    expect(plan.remoteActions).toEqual([]);
    expect(plan.pushChanges).toEqual([]);
    expect(plan.conflicts).toEqual([]);
  });

  it("pushes a delete for a local deletion and applies a remote tombstone", () => {
    const baseDoc = local("profile:meeting", "profile", "profiles/meeting/profile.md", "seed");
    const deletePlan = planSync({
      local: [],
      remote: [],
      base: [baseOf(baseDoc)],
      exclusions: [],
    });
    expect(deletePlan.pushChanges).toEqual([
      expect.objectContaining({
        docId: "profile:meeting",
        deleted: true,
        baseHash: baseDoc.contentHash,
      }),
    ]);

    const tombstone = { ...remote(baseDoc, 5), deletedAt: 10, content: "", contentHash: "" };
    const applyPlan = planSync({
      local: [baseDoc],
      remote: [tombstone],
      base: [baseOf(baseDoc)],
      exclusions: [],
    });
    expect(applyPlan.remoteActions).toEqual([
      expect.objectContaining({
        type: "delete",
        docId: "profile:meeting",
        deleteProfileSlug: "meeting",
      }),
    ]);
  });

  it("treats a script rename as an update under the same docId", () => {
    const oldDoc = local("script-1", "script", "scripts/Intro.md", "# Hi");
    const renamed = local("script-1", "script", "scripts/intro.md", "# Hi");
    const plan = planSync({
      local: [renamed],
      remote: [remote(oldDoc, 2)],
      base: [baseOf(oldDoc, 2)],
      exclusions: [],
    });
    expect(plan.pushChanges).toEqual([
      expect.objectContaining({
        docId: "script-1",
        path: "scripts/intro.md",
        baseHash: oldDoc.contentHash,
        deleted: false,
      }),
    ]);
    expect(plan.pushChanges.some((change) => change.deleted)).toBe(false);
    expect(plan.conflicts).toEqual([]);
  });
});

describe("resolveScriptDocIds", () => {
  const tracked = new Map([
    ["script-1", { docId: "script-1", path: "Intro.md", contentHash: "h1" }],
  ]);

  it("keeps the docId across a case-only rename", () => {
    const ids = resolveScriptDocIds({
      files: [{ filename: "intro.md", contentHash: "h1" }],
      tracked,
      newDocId: () => "new",
    });
    expect(ids.get("intro.md")).toBe("script-1");
  });

  it("keeps the docId across a title rename with edited content", () => {
    const ids = resolveScriptDocIds({
      files: [{ filename: "Opening.md", contentHash: "h2" }],
      tracked,
      newDocId: () => "new",
    });
    expect(ids.get("Opening.md")).toBe("script-1");
  });

  it("mints a new docId for a genuinely new script", () => {
    const ids = resolveScriptDocIds({
      files: [
        { filename: "Intro.md", contentHash: "h1" },
        { filename: "Fresh.md", contentHash: "h3" },
      ],
      tracked,
      newDocId: () => "new",
    });
    expect(ids.get("Intro.md")).toBe("script-1");
    expect(ids.get("Fresh.md")).toBe("new");
  });
});

describe("default seed content", () => {
  it.each(DEFAULT_PROFILE_SEEDS)("exports the exact seed for $slug", (seed) => {
    const content = defaultSeedProfileContent(seed.slug);
    expect(content).toContain(`name: ${seed.displayName}`);
    expect(content).toContain("confidential: false");
    expect(isUntouchedSeedDocument(`profile:${seed.slug}`, content!)).toBe(true);
  });
});
