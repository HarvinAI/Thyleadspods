import { registerEmailProvider } from "./provider";
import { instantlyAdapter } from "./adapters/instantly";
import { smartleadAdapter } from "./adapters/smartlead";

// Single place where concrete providers are wired in. Adding Instantly or a native
// sender later means one more import + register call here.
let booted = false;
export function bootExecutionProviders(): void {
  if (booted) return;
  registerEmailProvider(smartleadAdapter);
  registerEmailProvider(instantlyAdapter);
  booted = true;
}

bootExecutionProviders();

export { emailEngine } from "./engine";
export { getEmailProvider, listEmailProviders } from "./provider";
export { reconcileCampaigns } from "./reconcile";
export { drainJobs, runOneJob } from "./runner";
export * from "./types";
