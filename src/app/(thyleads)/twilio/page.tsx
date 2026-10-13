"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { hasTabAccess } from "@/lib/admin-tabs";
import TwilioConsole from "@/components/thyleads/twilio/twilio-console";

export default function TwilioPage() {
  const { user, hydrated } = useAuth();
  const router = useRouter();
  const allowed = !!user && user.accountType !== "enterprise" && hasTabAccess(user.role, user.accessTabs, "twilio");
  useEffect(() => {
    if (hydrated && user && !allowed) router.replace("/");
  }, [hydrated, user, allowed, router]);
  if (!allowed) return null;
  return <TwilioConsole />;
}
