import type { Metadata } from "next";

import { AssessView } from "@/components/views/AssessView";

export const metadata: Metadata = { title: "New assessment" };

export default function Page() {
  return <AssessView />;
}
