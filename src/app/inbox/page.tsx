"use client";

import { useAuth } from "@/lib/auth-context";
import { isHeadUser } from "@/components/enterprise/head/head-shell";
import { isSdrUser } from "@/components/enterprise/sdr/sdr-user";
import SdrInbox from "@/components/enterprise/sdr/inbox/sdr-inbox";
import MasterInbox from "@/components/inbox/master-inbox";
import HeadInbox from "@/components/enterprise/head/inbox/head-inbox";

export default function InboxPage() {
  const { user } = useAuth();
  if (isSdrUser(user)) return <SdrInbox />;
  if (isHeadUser(user)) return <HeadInbox />;
  return <MasterInbox />;
}
