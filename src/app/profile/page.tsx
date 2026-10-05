"use client";

import RoleRoute from "@/components/sdr/role-route";
import HeadProfile from "@/components/head/profile/head-profile";
import SdrProfile from "@/components/sdr/profile/sdr-profile";

export default function ProfilePage() {
  return <RoleRoute head={<HeadProfile />} sdr={<SdrProfile />} />;
}
