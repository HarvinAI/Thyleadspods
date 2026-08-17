export type SeedRole = "superadmin" | "admin" | "pod" | "client";

export interface SeedUser {
  name: string;
  email: string;
  password: string;
  role: SeedRole;
  podId?: string;
  projectId?: string;
  approverId?: string;
}

export const SEED_USERS: SeedUser[] = [
  { name: "Akash", email: "akash@thyleads.com", password: "superadmin123", role: "superadmin", approverId: "sales" },
  { name: "Bharath", email: "bharath@thyleads.com", password: "admin123", role: "admin", approverId: "sales" },
  { name: "Rahul Dev", email: "sales@thyleads.com", password: "admin123", role: "admin", approverId: "" },
  { name: "Kunal", email: "kunal@thyleads.com", password: "pod123", role: "pod", podId: "pod1", approverId: "bharath" },
  { name: "Shruti", email: "shruti@thyleads.com", password: "pod123", role: "pod", podId: "pod1", approverId: "bharath" },
  { name: "Manshi Kaverappa", email: "manshi@thyleads.com", password: "pod123", role: "pod", podId: "pod2", approverId: "bharath" },
  { name: "Naman", email: "naman@thyleads.com", password: "pod123", role: "pod", podId: "pod2", approverId: "bharath" },
  { name: "Krishna", email: "krishna@thyleads.com", password: "pod123", role: "pod", podId: "pod3", approverId: "bharath" },
  { name: "Mridul", email: "mridul@thyleads.com", password: "pod123", role: "pod", podId: "pod3", approverId: "bharath" },
  { name: "Sandeep", email: "sandeep@thyleads.com", password: "pod123", role: "pod", podId: "pod4", approverId: "bharath" },
  { name: "Pranesh", email: "pranesh@thyleads.com", password: "pod123", role: "pod", podId: "pod4", approverId: "bharath" },
  { name: "Thyleads", email: "thyleads@thyleads.com", password: "client123", role: "client", projectId: "p1" },
  { name: "CleverTap", email: "clevertap@thyleads.com", password: "client123", role: "client", projectId: "p2" },
  { name: "BlueDove", email: "bluedove@thyleads.com", password: "client123", role: "client", projectId: "p3" },
  { name: "Evality", email: "evality@thyleads.com", password: "client123", role: "client", projectId: "p4" },
  { name: "Onecap", email: "onecap@thyleads.com", password: "client123", role: "client", projectId: "p5" },
  { name: "Mynd", email: "mynd@thyleads.com", password: "client123", role: "client", projectId: "p6" },
  { name: "Actyv", email: "actyv@thyleads.com", password: "client123", role: "client", projectId: "p7" },
  { name: "Zigtal", email: "zigtal@thyleads.com", password: "client123", role: "client", projectId: "p8" },
  { name: "VWO", email: "vwo@thyleads.com", password: "client123", role: "client", projectId: "p9" },
  { name: "Pazo", email: "pazo@thyleads.com", password: "client123", role: "client", projectId: "p10" },
  { name: "Venwiz", email: "venwiz@thyleads.com", password: "client123", role: "client", projectId: "p11" },
  { name: "InFeedo", email: "infeedo@thyleads.com", password: "client123", role: "client", projectId: "p12" },
];

export const REMOVED_SEED_EMAILS: string[] = [
  "rajesh@thyleads.com",
  "rashi@thyleads.com",
];

const seedByEmail = new Map(SEED_USERS.map((u) => [u.email.toLowerCase(), u]));

export function getSeedUser(email: string): SeedUser | undefined {
  return seedByEmail.get(email.toLowerCase());
}

interface ReconcilableUser {
  email: string;
  name: string;
  role: SeedRole | string;
  podId?: string;
  projectId?: string;
  approverId?: string;
  status?: string;
  roleOverridden?: boolean;
  podIdOverridden?: boolean;
  save: () => Promise<unknown>;
}

export async function reconcileRoleFromSeed(user: ReconcilableUser): Promise<boolean> {
  const spec = getSeedUser(user.email);
  if (!spec) return false;
  const expectedRole = user.roleOverridden ? user.role : spec.role;
  const expectedPodId = user.podIdOverridden ? (user.podId || "") : (spec.podId || "");
  const expectedProjectId = spec.projectId || "";
  const expectedApproverId = spec.approverId || "";
  const drifted =
    user.name !== spec.name ||
    user.role !== expectedRole ||
    (user.podId || "") !== expectedPodId ||
    (user.projectId || "") !== expectedProjectId ||
    (user.approverId || "") !== expectedApproverId ||
    (user.status || "approved") !== "approved";
  if (!drifted) return false;
  user.name = spec.name;
  user.role = expectedRole;
  user.podId = expectedPodId;
  user.projectId = expectedProjectId;
  user.approverId = expectedApproverId;
  user.status = "approved";
  await user.save();
  return true;
}
