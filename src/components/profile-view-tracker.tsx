"use client";

import { useEffect } from "react";

export function ProfileViewTracker({ providerId }: { providerId: string }) {
  useEffect(() => {
    void fetch("/api/interactions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "profile_view", providerId }), keepalive: true }).catch(() => undefined);
  }, [providerId]);
  return null;
}
