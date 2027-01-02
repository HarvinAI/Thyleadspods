"use client";

import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import Integrations from "@/components/enterprise/crm/integrations";

function IntegrationsPage() {
  const { user } = useAuth();
  return user?.email ? <Integrations actor={user.email} /> : null;
}

export default function IntegrationsRoute() {
  return <RoleRoute head={<IntegrationsPage />} sdr={<IntegrationsPage />} />;
}
