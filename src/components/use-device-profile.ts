"use client";

import { useSyncExternalStore } from "react";
import type { DeviceProfile } from "@/core/scheduler";
import { detectDeviceProfile } from "@/lib/device";

const subscribe = (): (() => void) => () => {};

/** Device profile that hydrates as desktop and updates after mount. */
export function useDeviceProfile(): DeviceProfile {
  return useSyncExternalStore(
    subscribe,
    () => detectDeviceProfile(),
    () => "desktop",
  );
}
