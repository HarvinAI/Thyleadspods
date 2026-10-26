"use client";

import { Suspense } from "react";
import SupportConsole from "@/components/support/support-console";

export default function SupportPage() {
  return <Suspense fallback={null}><SupportConsole /></Suspense>;
}
