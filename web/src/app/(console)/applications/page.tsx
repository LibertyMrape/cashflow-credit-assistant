import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ApplicationsView } from "@/components/views/ApplicationsView";

export const metadata: Metadata = { title: "Applications" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
      <ApplicationsView />
    </Suspense>
  );
}
