import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { MerchantsView } from "@/components/views/MerchantsView";

export const metadata: Metadata = { title: "Merchants" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[60vh] rounded-xl" />}>
      <MerchantsView />
    </Suspense>
  );
}
