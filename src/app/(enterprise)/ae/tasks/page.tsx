"use client";

import SdrTasks from "@/components/enterprise/sdr/tasks/sdr-tasks";
import AiTasksCard from "@/components/enterprise/ae/tasks/ai-tasks";

export default function Page() {
  return <SdrTasks variant="ae" asideExtra={(reload) => <AiTasksCard onAdded={reload} />} />;
}
