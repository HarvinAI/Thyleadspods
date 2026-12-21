"use client";

import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import ApiAccess from "@/components/enterprise/api-access";

function ApiAccessPage() {
  const { user } = useAuth();
  return user?.email ? <ApiAccess actor={user.email} /> : null;
}

export default function ApiAccessRoute() {
  return <RoleRoute head={<ApiAccessPage />} sdr={<ApiAccessPage />} />;
}
