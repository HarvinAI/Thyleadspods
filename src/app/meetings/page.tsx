"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import MeetingsScreen from "@/components/head/meetings/meetings-screen";
import { isHeadUser } from "@/components/head/head-shell";
import { useAuth } from "@/lib/auth-context";

export default function MeetingsPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = isHeadUser(user);
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <MeetingsScreen />;
}
