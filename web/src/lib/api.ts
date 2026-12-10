import type { Assessment, SampleSummary } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
      else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg: string }) => d.msg).join("; ");
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchSamples(): Promise<SampleSummary[]> {
  return handle(await fetch(`${API_URL}/api/samples`));
}

export async function fetchSampleAssessment(id: string): Promise<Assessment> {
  return handle(await fetch(`${API_URL}/api/samples/${encodeURIComponent(id)}/assessment`));
}

export async function uploadAssessment(file: File, merchantName: string, currency: string): Promise<Assessment> {
  const form = new FormData();
  form.append("file", file);
  form.append("merchant_name", merchantName || file.name.replace(/\.(csv|json)$/i, ""));
  form.append("currency", currency || "USD");
  return handle(await fetch(`${API_URL}/api/assess/upload`, { method: "POST", body: form }));
}
