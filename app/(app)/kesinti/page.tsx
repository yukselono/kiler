import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { OutageLoader } from "./outage-loader";

export const metadata: Metadata = { title: "Kesinti modu" };

export default function OutagePage() {
  return (
    <Suspense fallback={<PageSkeleton title="Kesinti modu" />}>
      <OutageLoader />
    </Suspense>
  );
}
