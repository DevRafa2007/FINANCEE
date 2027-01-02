export type AccountType = "checking" | "savings" | "investment" | "cash" | "credit_card";
export type TransactionType = "income" | "expense" | "transfer";
export type TransactionSource = "manual" | "open_finance" | "ofx_csv" | "installment";
export type GoalKind = "savings" | "debt_boss";
export type Priority = "high" | "medium" | "low";

export type WidgetKey =
  | "treasury"
  | "spending_profile"
  | "hp_month"
  | "streak"
  | "separate_month"
  | "upcoming_bills"
  | "cards_summary"
  | "active_goals"
  | "mascot_tip";

export type NavTabKey =
  | "inicio"
  | "extrato"
  | "cartoes"
  | "plano"
  | "metas"
  | "bancos"
  | "estudio"
  | "relatorios"
  | "perfil"
  | "config";

export interface Profile {
  id: string;
  display_name: string;
  avatar_sprite: string;
  title: string;
  xp: number;
  coins: number;
  level: number;
  privacy_mode: boolean;
  onboarding_completed: boolean;
}

export interface HomeLayout {
  user_id: string;
  widgets: WidgetKey[];
  bottom_nav: NavTabKey[];
}

export interface BankConnection {
  id: string;
  user_id: string;
  provider: "pluggy" | "meupluggy" | "sandbox" | "manual";
  external_item_id: string | null;
  institution_name: string;
  institution_logo: string | null;
  status: "connected" | "syncing" | "error" | "consent_expiring" | "disconnected";
  consent_expires_at: string | null;
  last_synced_at: string | null;
  error_message: string | null;
}

export interface Account {
  id: string;
  user_id: string;
  bank_connection_id: string | null;
  external_account_id: string | null;
  name: string;
  institution_name: string;
  type: AccountType;
  balance_cents: number;
  color: string;
  sprite: string;
  is_archived: boolean;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  type: "expense" | "income" | "both";
  icon: string;
  color: string;
  is_system: boolean;
  sort_order: number;
}

export interface LabelRule {
  id: string;
  user_id: string;
  match_pattern: string;
  match_type: "contains" | "starts_with" | "exact";
  target_label: string;
  category_id: string | null;
  is_active: boolean;
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string | null;
  category_id: string | null;
  external_transaction_id: string | null;
  source: TransactionSource;
  bank_description: string;
  user_label: string | null;
  amount_cents: number;
  type: TransactionType;
  occurred_on: string;
  notes: string | null;
  tags: string[];
  receipt_path: string | null;
  parent_transaction_id: string | null;
  transfer_pair_id: string | null;
  is_labeled: boolean;
}

export interface CreditCard {
  id: string;
  user_id: string;
  account_id: string | null;
  name: string;
  bank_name: string;
  last_four: string;
  credit_limit_cents: number;
  closing_day: number;
  due_day: number;
  color: string;
  sprite: string;
  is_open_finance: boolean;
  is_archived: boolean;
}

export interface CardPurchase {
  id: string;
  user_id: string;
  card_id: string;
  category_id: string | null;
  user_label: string;
  bank_description: string | null;
  total_amount_cents: number;
  installment_count: number;
  purchased_on: string;
  notes: string | null;
}

export interface CardInstallment {
  id: string;
  user_id: string;
  card_id: string;
  purchase_id: string;
  installment_number: number;
  total_installments: number;
  billing_month: string;
  amount_cents: number;
  status: "planned" | "reconciled" | "paid";
  reconciled_transaction_id: string | null;
}

export interface Income {
  id: string;
  user_id: string;
  name: string;
  amount_cents: number;
  expected_day: number;
  is_recurring: boolean;
  month: string | null;
}

export interface RecurringBill {
  id: string;
  user_id: string;
  category_id: string | null;
  name: string;
  amount_cents: number;
  due_day: number;
  match_keyword: string | null;
  is_active: boolean;
}

export interface BillPayment {
  id: string;
  user_id: string;
  bill_id: string;
  month: string;
  amount_cents: number;
  paid_at: string | null;
  transaction_id: string | null;
  status: "pending" | "paid";
}

export interface BudgetEnvelope {
  id: string;
  user_id: string;
  category_id: string;
  month: string;
  limit_cents: number;
}

export interface InvestmentPlan {
  id: string;
  user_id: string;
  name: string;
  monthly_target_cents: number;
  percent_of_income: number | null;
  sprite: string;
  is_active: boolean;
}

export interface MonthClosing {
  id: string;
  user_id: string;
  month: string;
  total_income_cents: number;
  total_spent_cents: number;
  total_saved_cents: number;
  within_budget: boolean;
  goals_met: boolean;
  closed_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  linked_account_id: string | null;
  name: string;
  kind: GoalKind;
  sprite: string;
  color: string;
  target_cents: number;
  current_cents: number;
  deadline: string;
  monthly_yield_rate: number;
  priority: Priority;
  claimed_milestones: number[];
  is_completed: boolean;
  created_at: string;
}

export interface GoalContribution {
  id: string;
  user_id: string;
  goal_id: string;
  transaction_id: string | null;
  amount_cents: number;
  contributed_on: string;
  note: string | null;
}

export interface Streak {
  user_id: string;
  current_months: number;
  best_months: number;
  current_weeks: number;
  shields_available: number;
  last_completed_month: string | null;
}

export interface UserInventoryItem {
  id: string;
  user_id: string;
  item_key: string;
  item_type: "theme" | "mascot" | "sprite" | "pattern" | "badge" | "shield";
  unlocked_via: string;
}

export interface UserAchievement {
  id: string;
  user_id: string;
  achievement_key: string;
  unlocked_at: string;
}

export interface SharedDebt {
  id: string;
  user_id: string;
  transaction_id: string | null;
  friend_name: string;
  description: string;
  amount_cents: number;
  status: "pending" | "paid";
  created_at: string;
  paid_at: string | null;
}

export interface FinanceState {
  isDemo: boolean;
  userId: string;
  email: string | null;
  profile: Profile;
  layout: HomeLayout;
  bankConnections: BankConnection[];
  accounts: Account[];
  categories: Category[];
  labelRules: LabelRule[];
  transactions: Transaction[];
  cards: CreditCard[];
  cardPurchases: CardPurchase[];
  cardInstallments: CardInstallment[];
  incomes: Income[];
  recurringBills: RecurringBill[];
  billPayments: BillPayment[];
  budgets: BudgetEnvelope[];
  investmentPlans: InvestmentPlan[];
  monthClosings: MonthClosing[];
  goals: Goal[];
  goalContributions: GoalContribution[];
  streak: Streak;
  inventory: UserInventoryItem[];
  achievements: UserAchievement[];
  sharedDebts: SharedDebt[];
}
