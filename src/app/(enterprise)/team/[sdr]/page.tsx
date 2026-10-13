"use client";

import { useParams } from "next/navigation";
import HeadOnly from "@/components/enterprise/head/team/head-only";
import SdrDetail from "@/components/enterprise/head/team/sdr-detail";

export default function Page() {
  const params = useParams<{ sdr: string }>();
  return <HeadOnly><SdrDetail id={String(params?.sdr || "")} /></HeadOnly>;
}
