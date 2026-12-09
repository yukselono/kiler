import { Skeleton } from "@/components/ui/skeleton";

export function PageSkeleton({ title }: { title?: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      {title ? <h1 className="text-2xl font-semibold tracking-tight">{title}</h1> : <Skeleton className="h-8 w-40" />}
      <Skeleton className="h-24 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
    </div>
  );
}
