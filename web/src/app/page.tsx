import { Dashboard } from "@/components/Dashboard";

export default function Home() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-lg font-bold text-white">CF</div>
            <div>
              <div className="text-lg font-bold tracking-tight text-slate-900">Cash-Flow Credit Assistant</div>
              <div className="text-xs text-slate-500">Explainable credit for merchants without a credit history</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full bg-amber-50 px-3 py-1 font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Synthetic data · Not financial advice
            </span>
            <a
              href="https://github.com/LibertyMrape/cashflow-credit-assistant"
              className="rounded-full bg-slate-900 px-3 py-1 font-medium text-white hover:bg-slate-700"
            >
              GitHub
            </a>
          </div>
        </div>
      </header>
      <Dashboard />
      <footer className="pb-8 text-center text-xs text-slate-400">
        Independent concept project for African SMEs · Built by Liberty Murape · MIT licensed
      </footer>
    </div>
  );
}
