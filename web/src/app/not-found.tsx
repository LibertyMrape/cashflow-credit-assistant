import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="text-sm font-medium text-accent">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-fg">Page not found</h1>
      <p className="mt-2 text-sm text-muted">The page you asked for does not exist or has moved.</p>
      <Link href="/" className="mt-6 text-sm font-medium text-accent hover:underline">
        Back to the overview
      </Link>
    </div>
  );
}
