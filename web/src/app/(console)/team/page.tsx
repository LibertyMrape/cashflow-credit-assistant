import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { TeamView } from "@/components/views/TeamView";

export const metadata: Metadata = { title: "Team" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[60vh] rounded-xl" />}>
      <TeamView />
    </Suspense>
  );
}
