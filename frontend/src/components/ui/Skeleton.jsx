export function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-[#E2E7FB] bg-white p-5">
      <div className="pcs-skeleton h-4 w-24 rounded" />
      <div className="pcs-skeleton mt-3 h-8 w-32 rounded" />
      <div className="pcs-skeleton mt-3 h-3 w-40 rounded" />
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <div className="rounded-2xl border border-[#E2E7FB] bg-white p-6">
        <div className="pcs-skeleton h-5 w-48 rounded" />
        <div className="pcs-skeleton mt-4 h-56 w-full rounded-xl" />
      </div>
    </div>
  );
}
