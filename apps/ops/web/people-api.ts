import {
  opsBlockResultSchema,
  opsDeviceRevokeResultSchema,
  opsPeopleListResponseSchema,
  opsPersonDetailResponseSchema,
  opsPlanResultSchema,
} from "@invisible-assistant/domain/schemas";
import type {
  OpsBlockResult,
  OpsDevice,
  OpsDeviceRevokeResult,
  OpsPeopleListResponse,
  OpsPersonDetail,
  OpsPersonDetailResponse,
  OpsPersonSummary,
  OpsPlanResult,
  OpsPlanSetInput,
  OpsPlanSummary,
} from "@invisible-assistant/domain/schemas";

export type Person = OpsPersonSummary;
export type PersonDetail = OpsPersonDetail;
export type Plan = OpsPlanSummary;
export type Device = OpsDevice;

export class OpsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`ops request failed (${status}${code ? `: ${code}` : ""})`);
    this.name = "OpsApiError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function request<T>(
  path: string,
  parse: (value: unknown) => T,
  init: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new OpsApiError(0, "network_error");
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Keep null so a non-JSON error body is still read by status only.
  }
  if (!response.ok) {
    const code = isRecord(body) && typeof body.error === "string" ? body.error : "";
    throw new OpsApiError(response.status, code);
  }
  try {
    return parse(body);
  } catch {
    throw new OpsApiError(response.status, "invalid_response");
  }
}

function post<T>(path: string, body: unknown, parse: (value: unknown) => T): Promise<T> {
  return request<T>(path, parse, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function listPeople(args: {
  cursor?: string;
  query?: string;
}): Promise<OpsPeopleListResponse> {
  const params = new URLSearchParams();
  if (args.query) params.set("query", args.query);
  if (args.cursor) params.set("cursor", args.cursor);
  const query = params.toString();
  return request(`/api/ops/people${query ? `?${query}` : ""}`, (value) =>
    opsPeopleListResponseSchema.parse(value),
  );
}

export function getPerson(id: string): Promise<OpsPersonDetailResponse> {
  return request(`/api/ops/people/${encodeURIComponent(id)}`, (value) =>
    opsPersonDetailResponseSchema.parse(value),
  );
}

export function blockPerson(id: string): Promise<OpsBlockResult> {
  return post("/api/ops/people/block", { id }, (value) => opsBlockResultSchema.parse(value));
}

export function unblockPerson(id: string): Promise<OpsBlockResult> {
  return post("/api/ops/people/unblock", { id }, (value) => opsBlockResultSchema.parse(value));
}

export function setPlan(input: OpsPlanSetInput): Promise<OpsPlanResult> {
  return post("/api/ops/people/plan", input, (value) => opsPlanResultSchema.parse(value));
}

export function clearPlan(userId: string): Promise<OpsPlanResult> {
  return post("/api/ops/people/plan/clear", { userId }, (value) =>
    opsPlanResultSchema.parse(value),
  );
}

export function revokeDevice(userId: string, deviceId: string): Promise<OpsDeviceRevokeResult> {
  return post("/api/ops/people/devices/revoke", { userId, deviceId }, (value) =>
    opsDeviceRevokeResultSchema.parse(value),
  );
}

export function isApiNotLinked(error: unknown): boolean {
  return error instanceof OpsApiError && error.code === "api_not_linked";
}

export function describeOpsError(error: unknown): string {
  if (error instanceof OpsApiError) {
    if (error.code === "api_not_linked") {
      return "Yui Cloud is not linked to ops yet, so accounts are unavailable.";
    }
    if (error.code === "api_failed") {
      return "Yui Cloud did not answer. Try again shortly.";
    }
    if (error.code === "invalid_request") {
      return "Some details were not accepted. Check them and try again.";
    }
    if (error.code === "invalid_response") {
      return "Yui Cloud sent an unexpected answer. Try again shortly.";
    }
    if (error.code === "not_found") {
      return "That account no longer exists.";
    }
    if (error.code === "session_required" || error.code === "forbidden") {
      return "Your operator session is no longer valid. Reload the page.";
    }
    if (error.code === "bad_origin") {
      return "This request came from another site and was refused.";
    }
  }
  return "Yui Ops is unavailable. Try again shortly.";
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
}
