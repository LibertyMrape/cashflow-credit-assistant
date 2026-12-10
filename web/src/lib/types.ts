// Types mirroring the FastAPI response models (api/app/schemas.py).

export type Direction = "in" | "out";

export interface SampleSummary {
  id: string;
  name: string;
  business_type: string;
  location: string;
  profile: "healthy" | "seasonal" | "risky" | "fraudulent" | string;
  description: string;
  transactions: number;
}

export interface MerchantInfo {
  id?: string | null;
  name: string;
  business_type?: string | null;
  location?: string | null;
  profile?: string | null;
  description?: string | null;
}

export interface CashFlowFeatures {
  months_observed: number;
  period_start: string;
  period_end: string;
  transaction_count: number;
  total_inflow: number;
  total_outflow: number;
  avg_monthly_inflow: number;
  avg_monthly_outflow: number;
  median_monthly_net: number;
  worst_month_net: number;
  best_month_net: number;
  inflow_volatility: number;
  growth_trend: number;
  seasonality_index: number;
  inflow_outflow_ratio: number;
  days_with_sales_ratio: number;
  customer_concentration: number;
  unique_customers: number;
  negative_months_ratio: number;
  avg_ticket_size: number;
}

export interface FactorContribution {
  code: string;
  factor: string;
  label: string;
  value: string;
  points: number;
  explanation: string;
}

export interface ScoreOut {
  score: number;
  min_score: number;
  max_score: number;
  band: string;
  band_label: string;
  probability_of_default: number;
  positive_reasons: FactorContribution[];
  negative_reasons: FactorContribution[];
  contributions: FactorContribution[];
}

export interface StressTest {
  passed: boolean;
  worst_month_net: number;
  worst_month_coverage: number;
  worst_month_headroom: number;
  revenue_shock_headroom: number;
}

export interface LoanRecommendation {
  decision: "approve" | "refer" | "decline";
  amount: number;
  tenor_months: number;
  monthly_interest_rate: number;
  instalment: number;
  total_repayable: number;
  max_instalment_share: number;
  affordability_cap: number;
  median_monthly_net: number;
  stress_test: StressTest;
  currency: string;
  notes: string[];
}

export interface FraudFlag {
  rule: string;
  title: string;
  severity: "low" | "medium" | "high";
  explanation: string;
  evidence: string[];
  count: number;
}

export interface MonthPoint {
  month: string;
  inflow: number;
  outflow: number;
  net: number;
}

export interface Assessment {
  merchant: MerchantInfo;
  features: CashFlowFeatures;
  monthly: MonthPoint[];
  score: ScoreOut;
  loan: LoanRecommendation;
  fraud: { risk_level: "none" | "low" | "medium" | "high"; flags: FraudFlag[] };
  narrative: { text: string; source: "template" | "llm" };
}
