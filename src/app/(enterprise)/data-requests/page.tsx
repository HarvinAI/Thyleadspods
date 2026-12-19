"use client";

import { useAuth } from "@/lib/auth-context";
import RoleRoute from "@/components/enterprise/sdr/role-route";
import DataRequests from "@/components/enterprise/credits/data-requests";

function DataRequestsPage() {
  const { user } = useAuth();
  return user?.email ? <DataRequests actor={user.email} /> : null;
}

export default function DataRequestsRoute() {
  return <RoleRoute head={<DataRequestsPage />} />;
}
