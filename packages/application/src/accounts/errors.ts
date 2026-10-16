/** The user has no plan yet (they never picked License or Cloud). */
export class PlanNotFoundError extends Error {
  constructor() {
    super("No plan selected yet");
    this.name = "PlanNotFoundError";
  }
}

/** The Mac does not exist, belongs to someone else, or is already signed out. */
export class DeviceNotFoundError extends Error {
  constructor() {
    super("Device not found");
    this.name = "DeviceNotFoundError";
  }
}
