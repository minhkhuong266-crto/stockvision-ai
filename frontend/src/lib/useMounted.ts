"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** true sau khi hydrate xong ở client, false khi render trên máy chủ – không dùng setState trong effect. */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
