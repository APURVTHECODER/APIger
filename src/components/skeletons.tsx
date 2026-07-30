import { cn } from "@/lib/utils";

export function Shimmer({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-sm bg-surface-raised", className)} />;
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="grid grid-cols-12 items-center gap-4 px-4 py-2.5">
          <Shimmer className="col-span-1 h-3" />
          <Shimmer className="col-span-3 h-3" />
          <Shimmer className="col-span-3 h-3" />
          <Shimmer className="col-span-3 h-3" />
          <Shimmer className="col-span-2 h-3" />
        </div>
      ))}
    </div>
  );
}

export function TileSkeleton() {
  return (
    <div className="border border-border bg-surface p-4">
      <Shimmer className="h-2.5 w-20" />
      <Shimmer className="mt-4 h-7 w-16" />
      <Shimmer className="mt-3 h-2 w-28" />
    </div>
  );
}
