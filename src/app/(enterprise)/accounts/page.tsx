"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import HeadAccountsPage from "@/components/enterprise/head/accounts/accounts-page";
import SdrAccounts from "@/components/enterprise/sdr/accounts/sdr-accounts";

export default function AccountsRoute() {
  return <RoleRoute head={<HeadAccountsPage />} sdr={<SdrAccounts />} />;
}
