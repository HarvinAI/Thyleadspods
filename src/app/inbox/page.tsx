"use client";

import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/head/head-shell";
import MasterInbox from "@/components/inbox/master-inbox";
import HeadInbox from "@/components/head/inbox/head-inbox";

export default function InboxPage() {
  const { user } = useAuth();
  if (isHeadUser(user)) return <HeadInbox />;
  return <MasterInbox />;
}
