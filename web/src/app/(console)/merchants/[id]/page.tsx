import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { MerchantProfileView } from "@/components/views/MerchantProfileView";

export const metadata: Metadata = { title: "Merchant" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[60vh] rounded-xl" />}>
      <MerchantProfileView />
    </Suspense>
  );
}
