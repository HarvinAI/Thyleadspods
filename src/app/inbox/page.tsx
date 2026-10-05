"use client";

import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/head/head-shell";
import { isSdrUser } from "@/components/sdr/sdr-user";
import SdrInbox from "@/components/sdr/inbox/sdr-inbox";
import MasterInbox from "@/components/inbox/master-inbox";
import HeadInbox from "@/components/head/inbox/head-inbox";

export default function InboxPage() {
  const { user } = useAuth();
  if (isSdrUser(user)) return <SdrInbox />;
  if (isHeadUser(user)) return <HeadInbox />;
  return <MasterInbox />;
}
