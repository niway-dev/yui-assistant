- The Electron main/preload boundary: the renderer never touches Node, and every call crosses
  the typed `contextBridge` API built from `IPC_CHANNELS` and `DesktopApi`. A change that widens
  it, or passes unchecked input from the renderer to the main process, is a security finding.
- CLAUDE.md's "Docs track the code" table: a pull request that changes something a person can
  observe updates its docs page in the same pull request. A missing update is a note.
- An ADR's decision text is never rewritten; a changed decision is a new ADR or a dated
  Amendment.
