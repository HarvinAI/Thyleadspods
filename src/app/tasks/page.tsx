"use client";

import RoleRoute from "@/components/sdr/role-route";
import SdrTasks from "@/components/sdr/tasks/sdr-tasks";

export default function TasksRoute() {
  return <RoleRoute sdr={<SdrTasks />} />;
}
