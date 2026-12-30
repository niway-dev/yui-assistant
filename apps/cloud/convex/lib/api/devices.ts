/** The signed-in account's Macs (`/api/v1/devices*`). */
import { listDevices, revokeDevice, type AccountRepos } from "@invisible-assistant/application";
import { toDeviceView } from "@invisible-assistant/domain/accounts";
import { deviceViewSchema } from "@invisible-assistant/domain/schemas";
import { oc } from "@orpc/contract";
import { implement, ORPCError } from "@orpc/server";
import { z } from "zod";

import { ConvexAccountPlanRepository } from "../accountRepository";
import { ConvexDeviceRepository, DeviceLimitError, DeviceRevokedError } from "../deviceRepository";
import { ConvexTrialSessionRepository } from "../trialSessionRepository";
import { authMiddleware, type ApiContext } from "./context";

const registeredDeviceSchema = deviceViewSchema.extend({ deviceId: z.string() });

export const devicesContract = {
  list: oc.route({ method: "GET", path: "/devices" }).output(z.array(deviceViewSchema)),

  /** Signs the Mac out and frees its seat. 404 when it is not the user's or already signed out. */
  revoke: oc
    .route({ method: "POST", path: "/devices/{id}/revoke" })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.literal(true) })),

  /**
   * Registers this Mac or records its periodic check-in. Without `deviceId` the server mints one;
   * sending it back keeps the same row and seat across launches.
   */
  register: oc
    .route({ method: "POST", path: "/devices/register" })
    .input(
      z.object({
        deviceId: z.string().min(1).max(128).optional(),
        name: z.string().min(1).max(128),
        osVersion: z.string().min(1).max(128),
        appVersion: z.string().min(1).max(128),
      }),
    )
    .output(registeredDeviceSchema),
};

const impl = implement(devicesContract).$context<ApiContext>();

function repos(context: ApiContext): AccountRepos {
  return {
    plans: new ConvexAccountPlanRepository(context.ctx),
    devices: new ConvexDeviceRepository(context.ctx),
    trialSessions: new ConvexTrialSessionRepository(context.ctx),
  };
}

export const devicesRouter = impl.router({
  list: impl.list
    .use(authMiddleware)
    .handler(({ context }) =>
      listDevices({ repos: repos(context), userId: context.userId, now: new Date() }),
    ),

  revoke: impl.revoke.use(authMiddleware).handler(async ({ input, context }) => {
    const result = await revokeDevice({
      repos: repos(context),
      userId: context.userId,
      deviceId: input.id,
      now: new Date(),
    });
    if (result.error) throw new ORPCError("NOT_FOUND", { message: result.error.message });
    return result.data;
  }),

  register: impl.register.use(authMiddleware).handler(async ({ input, context }) => {
    const now = new Date();
    const devices = new ConvexDeviceRepository(context.ctx);
    try {
      const device = await devices.registerOrCheckIn({
        userId: context.userId,
        ...(input.deviceId === undefined ? {} : { deviceId: input.deviceId }),
        name: input.name,
        osVersion: input.osVersion,
        appVersion: input.appVersion,
        now,
      });
      return { deviceId: device.deviceId, ...toDeviceView(device, now) };
    } catch (error) {
      if (error instanceof DeviceRevokedError || error instanceof DeviceLimitError) {
        throw new ORPCError("CONFLICT", { message: error.message });
      }
      throw error;
    }
  }),
});
