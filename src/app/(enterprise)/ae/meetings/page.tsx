"use client";

import { useSearchParams } from "next/navigation";
import MeetingsList from "@/components/enterprise/ae/meetings/meetings-list";

export default function AeMeetingsPage() {
  const params = useSearchParams();
  const q = params.get("q") || "";
  const tab = params.get("tab") === "completed" ? "completed" : "upcoming";
  return <MeetingsList key={`${q}|${tab}`} initialQ={q} initialTab={tab} />;
}
