import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ApplicationDetail } from "@/components/views/ApplicationDetail";

export const metadata: Metadata = { title: "Application" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[70vh] rounded-xl" />}>
      <ApplicationDetail />
    </Suspense>
  );
}
