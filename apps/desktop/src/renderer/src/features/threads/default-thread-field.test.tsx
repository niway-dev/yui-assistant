import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { MeetingThread } from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { DefaultThreadField } from "./default-thread-field";

const TOM: MeetingThread = {
  id: "t-tom",
  name: "Weekly with Tom",
  defaultProfileSlug: null,
  preparation: "",
  commitments: [],
  decisions: [],
  proposals: [],
  createdAt: 1,
  updatedAt: 1,
};

describe("DefaultThreadField (profile editor)", () => {
  it("starts empty, saves a default thread the moment it changes, and clears it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ meetingThreads: [TOM] });
    renderWithProviders(<DefaultThreadField slug="one-on-one" />);

    const select = await screen.findByLabelText(/Default thread/);
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue("");
    expect(
      screen.getByText(
        "Preselected when starting from this profile. You can change it before starting.",
      ),
    ).toBeInTheDocument();

    await user.selectOptions(select, "t-tom");
    await waitFor(() => expect(state.profileDefaultThreads).toEqual({ "one-on-one": "t-tom" }));
    await waitFor(() => expect(select).toHaveValue("t-tom"));

    await user.selectOptions(select, "");
    await waitFor(() => expect(state.profileDefaultThreads).toEqual({}));
  });
});
