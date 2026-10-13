"use client";

import { Suspense, use } from "react";
import MeetingDetail from "@/components/enterprise/ae/meeting-detail/meeting-detail";

export default function AeMeetingRoute({ params }: { params: Promise<{ key: string }> }) {
  const { key } = use(params);
  return (
    <Suspense fallback={null}>
      <MeetingDetail meetingKey={decodeURIComponent(key)} />
    </Suspense>
  );
}
