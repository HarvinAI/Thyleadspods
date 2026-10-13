"use client";

import RoleRoute from "@/components/enterprise/sdr/role-route";
import SdrTasks from "@/components/enterprise/sdr/tasks/sdr-tasks";

export default function TasksRoute() {
  return <RoleRoute sdr={<SdrTasks />} />;
}
