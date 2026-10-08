"use client";

import SdrTasks from "@/components/sdr/tasks/sdr-tasks";
import AiTasksCard from "@/components/ae/tasks/ai-tasks";

export default function Page() {
  return <SdrTasks variant="ae" asideExtra={(reload) => <AiTasksCard onAdded={reload} />} />;
}
