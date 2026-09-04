/**
 * Converts a combo recorded by `@tanstack/react-hotkeys`'s `useHotkeyRecorder`
 * (ADR-0010) into an Electron accelerator string, and formats a persisted
 * accelerator for display. This is the seam ADR-0010 asks for: everything
 * downstream of this file only ever sees Electron accelerator strings —
 * TanStack's own shape never leaks past the recorder component that calls
 * `recordedHotkeyToAccelerator`.
 *
 * `useHotkeyRecorder`'s actual recorded shape, confirmed against the
 * installed `@tanstack/hotkeys@0.8.0` source
 * (`node_modules/@tanstack/hotkeys/src/{hotkey,hotkey-recorder,parse}.ts`)
 * rather than assumed from its docs:
 *
 * - `recordedHotkey: Hotkey | null` — a string of `+`-joined modifier
 *   tokens followed by one key token, e.g. `"Control+Alt+Up"`.
 * - The modifiers are **not always the canonical `Control`/`Alt`/`Shift`/`Meta`
 *   set the `Hotkey` type's own doc comment leads with.** When the platform's
 *   *primary* modifier is pressed alone (Cmd on mac, Ctrl on Windows/Linux —
 *   `parse.ts`'s `normalizedHotkeyStringFromParsed`, `canUseMod`), the
 *   recorder emits the literal token `"Mod"` instead — e.g. pressing Cmd+M on
 *   macOS records `"Mod+M"`, not `"Meta+M"`. This is the one thing the task's
 *   own research flagged as unconfirmed by a single canonical example, and it
 *   changes this function's shape: it must handle `Mod` as a fifth modifier
 *   token, not just the four `CanonicalModifier` values.
 * - An empty string (`""`) is a real, valid `recordedHotkey`/`onRecord`
 *   value: `HotkeyRecorder` emits it when Backspace/Delete is pressed with no
 *   other modifiers, its own "clear" signal.
 *
 * Electron's accelerator modifier keywords (`electronjs.org`, Keyboard
 * Shortcuts tutorial), checked directly rather than assumed: `Control`,
 * `Alt`, `Shift`, `Meta` (alias of `Super`) are all valid verbatim — no
 * modifier renaming needed for those four. `CommandOrControl` is Electron's
 * own platform-adaptive token and is the exact semantic match for TanStack's
 * `Mod` (Cmd on mac, Ctrl on Windows/Linux, from one string). Electron's
 * named non-modifier keys mostly match too (`Home`, `End`, `PageUp`,
 * `PageDown`, `Enter`, `Escape`, `Space`, `Tab`, `Backspace`, `Delete`, and
 * every letter/digit/function key/punctuation character `Hotkey` can
 * produce) — only the four arrow keys differ (`ArrowUp` etc. vs. Electron's
 * `Up`/`Down`/`Left`/`Right`), so that is the only key-name table this file
 * needs.
 */

const MODIFIER_TO_ACCELERATOR: Record<string, string> = {
  Mod: "CommandOrControl",
  Control: "Control",
  Alt: "Alt",
  Shift: "Shift",
  Meta: "Meta",
};

const KEY_TO_ACCELERATOR: Record<string, string> = {
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

/**
 * `null` means "not a bindable global shortcut": an empty recording (cleared,
 * or cancelled before any recognizable combo), or a combo with no modifier at
 * all. A bare key (e.g. just `"A"`) is a valid `Hotkey` value by TanStack's
 * own type, but registering it as a *global* shortcut would hijack that key
 * system-wide for every application — this editor never offers that, so the
 * conversion refuses it rather than producing an accelerator the caller would
 * have to separately decide to reject.
 */
export function recordedHotkeyToAccelerator(hotkey: string): string | null {
  if (!hotkey) return null;

  const parts = hotkey.split("+");
  const key = parts[parts.length - 1];
  const modifierTokens = parts.slice(0, -1);
  if (!key || modifierTokens.length === 0) return null;

  const accelerator: string[] = [];
  for (const token of modifierTokens) {
    const mapped = MODIFIER_TO_ACCELERATOR[token];
    if (!mapped) return null; // Not a token this parser recognizes — refuse rather than guess.
    accelerator.push(mapped);
  }
  accelerator.push(KEY_TO_ACCELERATOR[key] ?? key);
  return accelerator.join("+");
}

const ACCELERATOR_LABELS: Record<string, string> = {
  CommandOrControl: "Ctrl/⌘",
  Command: "⌘",
  Cmd: "⌘",
  Control: "Ctrl",
  Ctrl: "Ctrl",
  Alt: "Alt",
  Option: "⌥",
  Shift: "⇧",
  Meta: "⌘/Win",
  Super: "⌘/Win",
};

/**
 * Renders a persisted Electron accelerator string for display. Hand-written
 * rather than TanStack's `formatForDisplay` — accelerator strings and
 * `Hotkey` strings are two different shapes (see the module doc above), and
 * ADR-0010 names exactly this as an acceptable non-goal for the library.
 */
export function formatAccelerator(accelerator: string): string {
  return accelerator
    .split("+")
    .map((token) => ACCELERATOR_LABELS[token] ?? token)
    .join(" + ");
}
