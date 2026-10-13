"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrAccounts from "@/components/enterprise/sdr/accounts/sdr-accounts";

export default function AccountsRoute() {
  return <RoleRoute head={<SdrAccounts />} sdr={<SdrAccounts />} />;
}
