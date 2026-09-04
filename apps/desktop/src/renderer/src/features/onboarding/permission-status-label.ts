import type { MessageKey } from "@invisible-assistant/i18n";
import type { PermissionState } from "@shared/types";

/**
 * One message key per real `PermissionState` — shared by the onboarding flow
 * and the Settings page's own permission-status row, so the two surfaces
 * never describe the same OS status with different words. Pure data, no
 * component logic, so it is trivially reusable and testable on its own.
 */
export const PERMISSION_STATUS_LABEL_KEY: Record<PermissionState, MessageKey> = {
  granted: "permissions.statusGranted",
  denied: "permissions.statusDenied",
  "not-determined": "permissions.statusNotDetermined",
  unavailable: "permissions.statusUnavailable",
};
