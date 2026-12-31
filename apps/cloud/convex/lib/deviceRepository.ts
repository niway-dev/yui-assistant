/** `IDeviceRepository` for an action, over `devices.ts` (one transaction per call). */
import type { IDeviceRepository } from "@invisible-assistant/domain/repositories";
import type { CreateDevice, Device } from "@invisible-assistant/domain/schemas";

import { internal } from "../_generated/api";
import type { DeviceRecord } from "../devices";
import type { RunCtx } from "./accountRepository";

export class DeviceRevokedError extends Error {
  constructor() {
    super("This Mac was signed out. Sign in again from the desktop app.");
    this.name = "DeviceRevokedError";
  }
}

export class DeviceLimitError extends Error {
  constructor() {
    super("Device limit reached. Sign out an unused Mac first.");
    this.name = "DeviceLimitError";
  }
}

export interface RegisteredDevice extends Device {
  deviceId: string;
}

function toDevice(record: DeviceRecord): Device {
  return {
    id: record.id,
    userId: record.userId,
    name: record.name,
    osVersion: record.osVersion,
    appVersion: record.appVersion,
    lastCheckAt: new Date(record.lastCheckAt),
    revokedAt: record.revokedAt === null ? null : new Date(record.revokedAt),
    createdAt: new Date(record.createdAt),
  };
}

export class ConvexDeviceRepository implements IDeviceRepository {
  constructor(private ctx: RunCtx) {}

  async listActiveByUserId(userId: string): Promise<Device[]> {
    const records = await this.ctx.runQuery(internal.devices.listActiveByUserId, { userId });
    return records.map(toDevice);
  }

  async countActiveByUserId(userId: string): Promise<number> {
    return this.ctx.runQuery(internal.devices.countActiveByUserId, { userId });
  }

  async create(data: CreateDevice): Promise<Device> {
    const record = await this.ctx.runMutation(internal.devices.create, {
      userId: data.userId,
      name: data.name,
      osVersion: data.osVersion,
      appVersion: data.appVersion,
      lastCheckAt: data.lastCheckAt.getTime(),
      ...(data.createdAt === undefined ? {} : { createdAt: data.createdAt.getTime() }),
    });
    return toDevice(record);
  }

  async revoke(id: string, userId: string, at: Date): Promise<boolean> {
    return this.ctx.runMutation(internal.devices.revoke, {
      id,
      userId,
      at: at.getTime(),
    });
  }

  async registerOrCheckIn(params: {
    userId: string;
    deviceId?: string;
    name: string;
    osVersion: string;
    appVersion: string;
    now: Date;
  }): Promise<RegisteredDevice> {
    const outcome = await this.ctx.runMutation(internal.devices.registerOrCheckIn, {
      userId: params.userId,
      ...(params.deviceId === undefined ? {} : { deviceId: params.deviceId }),
      name: params.name,
      osVersion: params.osVersion,
      appVersion: params.appVersion,
      now: params.now.getTime(),
    });
    if (outcome.kind === "revoked") throw new DeviceRevokedError();
    if (outcome.kind === "limit") throw new DeviceLimitError();
    return { ...toDevice(outcome.device), deviceId: outcome.device.deviceId };
  }
}
