import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { BrandMark } from "@/components/shell/Brand";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center px-6 text-center">
      <BrandMark className="size-10" />
      <p className="mt-6 font-mono text-sm font-medium text-primary">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">The page you asked for does not exist or has moved.</p>
      <Button asChild variant="outline" className="mt-6">
        <Link href="/">
          <ArrowLeft /> Back to the overview
        </Link>
      </Button>
    </main>
  );
}
