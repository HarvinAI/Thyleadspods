"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import HeadProfile from "@/components/enterprise/head/profile/head-profile";
import SdrProfile from "@/components/enterprise/sdr/profile/sdr-profile";

export default function ProfilePage() {
  return <RoleRoute head={<HeadProfile />} sdr={<SdrProfile />} />;
}
