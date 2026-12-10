"use client";

import { useRef, useState } from "react";

import { cn, PROFILE_STYLES } from "@/lib/format";
import type { SampleSummary } from "@/lib/types";

interface Props {
  samples: SampleSummary[];
  selected: string | null;
  loading: boolean;
  onPick: (id: string) => void;
  onUpload: (file: File, name: string, currency: string) => void;
}

export function MerchantPicker({ samples, selected, loading, onPick, onUpload }: Props) {
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onUpload(file, name, currency);
  };

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Sample merchants</h2>
        <ul className="mt-3 space-y-2">
          {samples.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                disabled={loading}
                onClick={() => onPick(s.id)}
                className={cn(
                  "w-full rounded-xl border p-3 text-left transition hover:border-emerald-400 hover:shadow-sm disabled:opacity-60",
                  selected === s.id ? "border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-500" : "border-slate-200 bg-white",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{s.name}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ring-1 ring-inset",
                      PROFILE_STYLES[s.profile] ?? "bg-slate-100 text-slate-700 ring-slate-300",
                    )}
                  >
                    {s.profile}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {s.business_type} · {s.location}
                </div>
              </button>
            </li>
          ))}
          {samples.length === 0 && <li className="text-sm text-slate-500">Loading samples…</li>}
        </ul>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Assess your own data</h2>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Merchant name"
            className="col-span-2 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <input
            value={currency}
            onChange={(e) => setCurrency(e.target.value.toUpperCase().slice(0, 3))}
            aria-label="Currency"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm uppercase outline-none focus:border-emerald-500"
          />
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={cn(
            "mt-2 cursor-pointer rounded-xl border-2 border-dashed p-5 text-center text-sm transition",
            dragging ? "border-emerald-500 bg-emerald-50" : "border-slate-300 hover:border-emerald-400",
          )}
        >
          <div className="font-medium text-slate-700">Drop a CSV or JSON statement</div>
          <div className="mt-1 text-xs text-slate-500">Columns: timestamp, amount, direction (in/out), counterparty</div>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </section>
    </div>
  );
}
