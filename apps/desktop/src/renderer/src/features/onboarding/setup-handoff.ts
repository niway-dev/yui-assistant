import { create } from "zustand";

/**
 * Where the setup wizard leaves the person when it closes: on Home, with the
 * profile it just created selected, or with the quick call selected.
 *
 * The wizard and Home are siblings (`App` draws the wizard over `BaseApp`),
 * and Home loaded its profile list before the wizard created one, so it would
 * neither show nor select the new profile on its own. This is the one-shot
 * note between them: the wizard sets it, `BaseApp` switches to Home and
 * refreshes its counts, Home refreshes its list, applies the selection and
 * clears it. It is renderer state only, never a stored preference.
 */
export type SetupHandoff = { kind: "profile"; slug: string } | { kind: "quick" };

interface SetupHandoffState {
  pending: SetupHandoff | null;
  set: (handoff: SetupHandoff) => void;
  clear: () => void;
}

export const useSetupHandoff = create<SetupHandoffState>((set) => ({
  pending: null,
  set: (handoff) => set({ pending: handoff }),
  clear: () => set({ pending: null }),
}));
