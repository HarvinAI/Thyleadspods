"use client";

import RoleRoute from "@/components/sdr/role-route";
import MeetingsScreen from "@/components/head/meetings/meetings-screen";
import SdrMeetings from "@/components/sdr/meetings/sdr-meetings";

export default function MeetingsPage() {
  return <RoleRoute head={<MeetingsScreen />} sdr={<SdrMeetings />} />;
}
