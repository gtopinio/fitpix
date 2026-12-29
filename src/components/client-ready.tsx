"use client";

import { useEffect } from "react";

/** Marks the document as hydrated so end-to-end tests can wait for interactivity. */
export function ClientReady(): null {
  useEffect(() => {
    document.documentElement.dataset.ready = "true";
  }, []);
  return null;
}
