import { connectDB } from "@/lib/mongodb";
import UserModel from "@/lib/models/user";

export async function clientOwnsProject(email: string, projectId: string): Promise<boolean> {
  const e = (email || "").toLowerCase().trim();
  const pid = (projectId || "").trim();
  if (!e || !pid) return false;
  await connectDB();
  const u = await UserModel.findOne({ email: e }).select("role projectId").lean<{ role?: string; projectId?: string }>();
  return u?.role === "client" && (u.projectId || "").trim() === pid;
}
