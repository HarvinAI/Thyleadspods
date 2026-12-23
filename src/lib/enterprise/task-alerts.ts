export type TaskAlert = { id: string; title: string; detail?: string; href?: string; action?: string; tone?: "done" | "problem"; noteId?: string };

let alerts: TaskAlert[] = [];
let hosts = 0;
let serial = 0;
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };

export const subscribeAlerts = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };
export const alertsNow = () => alerts;

export function hostAlerts(): () => void {
  hosts += 1;
  return () => { hosts -= 1; };
}

export function notifyTask(a: Omit<TaskAlert, "id"> & { id?: string }): boolean {
  if (hosts === 0) return false;
  const id = a.id || `local-${++serial}`;
  if (alerts.some((x) => x.id === id)) return true;
  alerts = [...alerts, { ...a, id }].slice(-4);
  emit();
  return true;
}

export function dismissTask(id: string) {
  alerts = alerts.filter((a) => a.id !== id);
  emit();
}
