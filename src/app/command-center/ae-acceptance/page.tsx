"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import HeadAeAcceptance from "@/components/head/cc/head-ae-acceptance";
import { isHeadUser } from "@/components/head/head-shell";
import { useAuth } from "@/lib/auth-context";

export default function AeAcceptancePage() {
  const { user } = useAuth();
  const router = useRouter();
  const allowed = isHeadUser(user);

  useEffect(() => {
    if (user && !allowed) router.replace("/");
  }, [user, allowed, router]);

  if (!user || !allowed) return null;
  return <HeadAeAcceptance />;
}
