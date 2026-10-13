"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import MeetingsScreen from "@/components/enterprise/head/meetings/meetings-screen";
import SdrMeetings from "@/components/enterprise/sdr/meetings/sdr-meetings";

export default function MeetingsPage() {
  return <RoleRoute head={<MeetingsScreen />} sdr={<SdrMeetings />} />;
}
