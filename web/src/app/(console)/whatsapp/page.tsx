import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { WhatsAppView } from "@/components/views/WhatsAppView";

export const metadata: Metadata = { title: "WhatsApp assistant" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="h-[640px] rounded-xl" />}>
      <WhatsAppView />
    </Suspense>
  );
}
