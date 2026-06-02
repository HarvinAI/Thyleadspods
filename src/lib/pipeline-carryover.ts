import { connectDB } from "@/lib/mongodb";
import ClientDetail from "@/lib/models/client-detail";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function currentMonthIST(): { year: number; monthIdx: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return { year, monthIdx: month - 1 };
}

export async function carryForwardPipeline(): Promise<{ moved: number }> {
  await connectDB();
  const { year: curYear, monthIdx: curMonthIdx } = currentMonthIST();
  if (!Number.isFinite(curYear) || curMonthIdx < 0) return { moved: 0 };

  const curMonthName = MONTH_NAMES[curMonthIdx];
  const newDate = `${curYear}-${String(curMonthIdx + 1).padStart(2, "0")}-01`;

  const pipeline = await ClientDetail.find({ meetingStatus: "pipeline" })
    .select("projectId id month year")
    .lean<Array<{ projectId: string; id: string; month?: string; year?: number }>>();

  const stale = pipeline.filter((r) => {
    const y = Number(r.year) || 0;
    const mIdx = MONTH_NAMES.findIndex((n) => n.toLowerCase() === String(r.month || "").trim().toLowerCase());
    if (y === 0 || mIdx < 0) return false;
    return y < curYear || (y === curYear && mIdx < curMonthIdx);
  });

  if (stale.length === 0) return { moved: 0 };

  await ClientDetail.bulkWrite(
    stale.map((r) => ({
      updateOne: {
        filter: { projectId: r.projectId, id: r.id },
        update: { $set: { month: curMonthName, year: curYear, meetingDate: newDate } },
      },
    })),
    { ordered: false }
  );

  return { moved: stale.length };
}
