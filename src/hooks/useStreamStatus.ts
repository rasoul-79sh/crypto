"use client";

import { useEffect, useState } from "react";
import { getToobitStream, type StreamStatus } from "@/lib/toobit/stream";

export function useStreamStatus(): StreamStatus {
  const [status, setStatus] = useState<StreamStatus>("idle");
  useEffect(() => getToobitStream().onStatus(setStatus), []);
  return status;
}
