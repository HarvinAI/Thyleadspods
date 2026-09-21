"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import MeetingsBooked from "@/components/command-center/meetings-booked";
import { useAuth } from "@/lib/auth-context";

/**
 * The Meetings Booked breakdown, reached from the nav or from the Command Center's own
 * card. It reports on the whole team, so it is the head of sales' screen — anyone else
 * is sent back to their own home rather than shown their colleagues' numbers.
 */
export default function MeetingsBookedPage() {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = user?.accountType === "enterprise" && user?.entRole === "ent_admin";

  useEffect(() => {
    if (user && !allowed) router.replace("/");
  }, [user, allowed, router]);

  if (!user || !allowed) return null;
  return <MeetingsBooked />;
}
