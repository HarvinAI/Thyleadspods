import { ACCOUNT_FIELDS } from "@/lib/enterprise/build-fields";
import type { Run } from "@/components/enterprise/data-building/build-progress";

export function stagesOf(run: Run): Run["stages"] {
  const addons = (run.fields?.accounts || []).some((k) => ACCOUNT_FIELDS.find((f) => f.key === k)?.optional);
  return run.stages.filter((s) => {
    if (s.status === "running" || s.status === "error") return true;
    if (s.status === "skipped") return false;
    if (s.key === "extras" && !addons && s.status === "pending") return false;
    if (s.key === "score" && run.journey === "generate" && !run.scoring) return false;
    return true;
  });
}
