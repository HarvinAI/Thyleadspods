import { SkeletonList } from "@/components/page-loader";

export default function Loading() {
  return (
    <div className="px-6 py-6 max-w-[1400px]">
      <div className="skln h-6 w-48 rounded mb-2" />
      <div className="skln h-3 w-72 rounded mb-6" />
      <SkeletonList rows={8} />
    </div>
  );
}
