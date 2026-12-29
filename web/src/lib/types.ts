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

// ---------------------------------------------------------------- officer console (api/app/applications.py)

export type AppStatus = "in_review" | "approved" | "declined" | "referred" | "disbursed" | "withdrawn";
export type DecisionAction = "approve" | "decline" | "refer" | "disburse" | "withdraw";

export interface ApplicationSummary {
  id: string;
  reference: string;
  merchant_name: string;
  business_type: string | null;
  location: string | null;
  phone_masked: string | null;
  currency: string;
  source: string;
  status: AppStatus;
  model_decision: "approve" | "refer" | "decline";
  score: number;
  band: string;
  fraud_risk: "none" | "low" | "medium" | "high";
  offered_amount: number;
  approved_amount: number | null;
  needs_callback: boolean;
  created_at: string;
  updated_at: string;
}

export interface Application extends ApplicationSummary {
  phone: string | null;
  approved_tenor: number | null;
  decision_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  is_override: boolean;
  allowed_actions: DecisionAction[];
  assessment: Assessment;
  /** What the signed-in user may do with this application (docs/ACCOUNTS.md). */
  permissions?: ApplicationPermissions;
  /** How a disbursed loan is doing; null until an officer records it. */
  repayment_status?: RepaymentStatus | null;
  repayment_note?: string | null;
  repayment_updated_at?: string | null;
  repayment_updated_by?: string | null;
}

export type RepaymentStatus = "current" | "late" | "defaulted" | "repaid";

export interface RepaymentBook {
  disbursed_loans: number;
  tracked_loans: number;
  by_status: Record<string, number>;
  at_risk_amount: number;
  /** Share (0 to 1) of outstanding disbursed value that is late or defaulted. */
  portfolio_at_risk: number;
}

export interface ApplicationPermissions {
  can_decide: boolean;
  actions: DecisionAction[];
  reason: string | null;
}

export interface AuditEvent {
  id: number;
  at: string;
  actor: string;
  actor_role?: Role | null;
  action: string;
  detail: Record<string, unknown>;
}

export interface ActivityEvent extends AuditEvent {
  application_id?: string | null;
  reference?: string | null;
  merchant_name?: string | null;
}

export interface PeriodMetrics {
  applications: number;
  approved: number;
  declined: number;
  approval_rate: number;
  approved_volume: number;
  average_score: number;
  fraud_referrals: number;
}

export interface TrendPoint {
  date: string;
  applications: number;
  approved: number;
  declined: number;
  approved_volume: number;
}

export interface PortfolioTrends {
  days: number;
  start: string;
  end: string;
  points: TrendPoint[];
  current: PeriodMetrics;
  previous: PeriodMetrics;
}

export interface ScheduleRow {
  n: number;
  due_date: string;
  opening_balance: number;
  instalment: number;
  interest: number;
  principal: number;
  closing_balance: number;
}

export interface Schedule {
  amount: number;
  tenor_months: number;
  monthly_interest_rate: number;
  instalment: number;
  total_repayable: number;
  total_interest: number;
  currency: string;
  rows: ScheduleRow[];
}

export interface Simulation {
  amount: number;
  tenor_months: number;
  monthly_interest_rate: number;
  instalment: number;
  total_repayable: number;
  share_of_median_net: number;
  worst_month_coverage: number;
  verdict: "within_policy" | "needs_override" | "outside_policy";
  checks: { key: string; label: string; passed: boolean; detail: string }[];
  currency: string;
}

export interface PortfolioSummary {
  total_applications: number;
  by_status: Record<string, number>;
  approval_rate: number;
  approved_volume: number;
  disbursed_volume: number;
  average_score: number;
  fraud_referrals: number;
  callbacks_requested: number;
  score_distribution: Record<string, number>;
  whatsapp_conversations: number;
  repayments?: RepaymentBook | null;
}

export interface WaMessage {
  id: number;
  phone: string;
  direction: "in" | "out";
  body: string;
  media_name: string | null;
  channel: string;
  status: string;
  created_at: string;
}

export interface WaSession {
  phone: string;
  channel: string;
  state: string;
  consent: number | boolean | null;
  consent_at: string | null;
  application_id: string | null;
  last_inbound_at: string | null;
  updated_at: string;
  last_message?: string | null;
  message_count?: number;
}

export interface WhatsAppStatus {
  active_provider: "simulator" | "meta" | "twilio";
  providers: Record<string, { configured: boolean; webhook_url?: string }>;
  decision_template: boolean;
}

export interface Health {
  status: string;
  auth_enabled?: boolean;
  database?: string;
  whatsapp_provider?: string;
  demo_accounts?: boolean;
}

// ---------------------------------------------------------------- accounts and profiles (docs/ACCOUNTS.md)

export type Role = "admin" | "officer" | "viewer";

export interface User {
  id: number;
  email: string;
  name: string;
  initials: string;
  role: Role;
  title: string | null;
  phone: string | null;
  branch: string | null;
  /** USD; null means no limit (admins). */
  approval_limit: number | null;
  active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface LoginResponse {
  token: string;
  expires_at: string;
  user: User;
}

export interface ProfileUpdate {
  name?: string;
  title?: string | null;
  phone?: string | null;
  branch?: string | null;
}

export interface UserCreate {
  email: string;
  name: string;
  role: Role;
  password: string;
  title?: string | null;
  phone?: string | null;
  branch?: string | null;
  approval_limit?: number | null;
}

export interface UserUpdate {
  name?: string;
  role?: Role;
  title?: string | null;
  phone?: string | null;
  branch?: string | null;
  approval_limit?: number | null;
  active?: boolean;
}

export interface MerchantSummary {
  /** Stable slug of the normalised merchant name. */
  id: string;
  name: string;
  phone: string | null;
  sector: string | null;
  location: string | null;
  applications: number;
  latest_status: AppStatus;
  latest_score: number | null;
  latest_band: string | null;
  total_approved: number;
  total_disbursed: number;
  currency: string;
  whatsapp_consent: boolean;
  last_activity_at: string;
}

export interface MerchantProfile extends MerchantSummary {
  /** Newest first. */
  application_list: ApplicationSummary[];
  whatsapp: { phone: string; consent: boolean; opted_out: boolean; last_message_at: string | null } | null;
  /** Newest first, max 50, across all their applications. */
  timeline: AuditEvent[];
}

export interface OrgSettings {
  organisation_name: string;
  currency: string;
  default_tenor_months: number;
  /** Default approval limit for new officers. */
  officer_approval_limit: number;
  /** Read only. */
  whatsapp_provider: string;
}
