"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import MeetingsBooked from "@/components/enterprise/command-center/meetings-booked";
import HeadMeetingsBooked from "@/components/enterprise/head/cc/head-meetings-booked";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { useAuth } from "@/lib/auth-context";

export default function MeetingsBookedPage() {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = user?.accountType === "enterprise" && user?.entRole === "ent_admin";

  useEffect(() => {
    if (user && !allowed) router.replace("/");
  }, [user, allowed, router]);

  if (!user || !allowed) return null;
  return isHeadUser(user) ? <HeadMeetingsBooked /> : <MeetingsBooked />;
}
