import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ActivityView } from "@/components/views/ActivityView";

export const metadata: Metadata = { title: "Activity log" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[60vh] rounded-xl" />}>
      <ActivityView />
    </Suspense>
  );
}
