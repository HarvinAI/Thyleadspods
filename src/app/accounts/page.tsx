"use client";

import RoleRoute from "@/components/sdr/role-route";
import HeadAccountsPage from "@/components/head/accounts/accounts-page";
import SdrAccounts from "@/components/sdr/accounts/sdr-accounts";

export default function AccountsRoute() {
  return <RoleRoute head={<HeadAccountsPage />} sdr={<SdrAccounts />} />;
}
