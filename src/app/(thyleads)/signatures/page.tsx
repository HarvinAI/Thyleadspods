"use client";

import { useAuth } from "@/lib/auth-context";
import Signature from "@/components/thyleads/signature";

export default function SignaturesPage() {
  const { user } = useAuth();
  if (!user) return null;
  return <Signature />;
}
