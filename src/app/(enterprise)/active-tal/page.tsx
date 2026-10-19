"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import DataBuilding from "@/components/enterprise/data-building/data-building";

export default function ActiveTalRoute() {
  return <RoleRoute head={<DataBuilding section="tal" />} sdr={<DataBuilding section="tal" />} />;
}
