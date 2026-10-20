import { authClient } from "./auth-client";

/** Ends the session in this browser and returns to the sign-in page. */
export async function signOutAndRedirect(): Promise<void> {
  await authClient.signOut();
  window.location.assign("/login");
}
