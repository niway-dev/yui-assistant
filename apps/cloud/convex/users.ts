import type { MutationCtx } from "./_generated/server";

/**
 * Runs inside the transaction that deletes the Better Auth user. Convex does not cascade deletes,
 * so app tables owned by the user are removed here as they are added (account plans and devices
 * land with the `/api/v1` contract). Today the only app table is `rateLimits`, which holds hashed
 * addresses and emails rather than user ids.
 *
 * Logs the deletion with ids only, never an email or name.
 */
export async function deleteUserData(_ctx: MutationCtx, userId: string): Promise<void> {
  console.info(JSON.stringify({ name: "user.deleted", userId }));
}
