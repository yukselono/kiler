import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { TourLoader } from "../tour-loader";

export const metadata: Metadata = { title: "Tur modu" };

/** Bir konumun turu (`/tur/{konumId}`); QR etiketi `/q/{token}` buraya yönlendirir. */
export default function TourLocationPage({ params }: PageProps<"/tur/[konum]">) {
  return (
    <Suspense fallback={<PageSkeleton title="Tur modu" />}>
      <TourLoader params={params} />
    </Suspense>
  );
}
