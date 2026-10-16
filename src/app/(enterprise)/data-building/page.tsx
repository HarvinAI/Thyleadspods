"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import DataBuilding from "@/components/enterprise/data-building/data-building";

export default function DataBuildingRoute() {
  return <RoleRoute head={<DataBuilding />} sdr={<DataBuilding />} />;
}
