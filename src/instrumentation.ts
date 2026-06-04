export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startInboxBackgroundSync } = await import("@/lib/inbox-background-sync");
  startInboxBackgroundSync();
  await import("@/lib/scheduled-send");
}
