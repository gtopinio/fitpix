// Device classification used for scheduler limits and intake validation.
import type { DeviceProfile } from "@/core/scheduler";

export function detectDeviceProfile(): DeviceProfile {
  if (
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  ) {
    return "mobile";
  }
  return "desktop";
}

export function detectCores(): number {
  if (typeof navigator !== "undefined" && navigator.hardwareConcurrency > 0) {
    return navigator.hardwareConcurrency;
  }
  return 4;
}
