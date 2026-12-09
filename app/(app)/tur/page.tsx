import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { TourLoader } from "./tour-loader";

export const metadata: Metadata = { title: "Tur modu" };

export default function TourPage() {
  return (
    <Suspense fallback={<PageSkeleton title="Tur modu" />}>
      <TourLoader />
    </Suspense>
  );
}
