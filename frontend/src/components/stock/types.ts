/** Kiểu dữ liệu dùng chung cho các trang cổ phiếu (khớp backend/app/routers/stocks.py, signals.py). */

export type Num = number | null;

export type SignalOut = {
  id: string;
  ticker: string;
  signal_type: string;
  signal_name: string;
  strategy: string | null;
  strategy_name: string | null;
  bar_date: string;
  created_at: string;
  price: number;
  buy_zone: [Num, Num];
  target1: Num;
  target2: Num;
  stop_loss: Num;
  rr_ratio: Num;
  expected_return_pct: Num;
  risk_pct: Num;
  score: Num;
  horizon: string | null;
  explanation: { strategy_name?: string; reasons?: string[]; warnings?: string[]; other_strategies?: string[]; invalidate?: string; market_ok?: boolean; sector_score?: number } | null;
  algo_version: string | null;
  status: string;
  closed_at: string | null;
  close_price: Num;
  result_pct: Num;
  outcome: string | null;
  history: { date: string; event: string; version?: string; price?: number; pnl_pct?: number }[] | null;
};

export type RatingComponent = { key: string; name: string; points: number; max: number; why: string };
export type Rating = { score: number; grade: string; label: string; components: RatingComponent[]; prev_score: Num; delta: Num };
export type PointsComponent = { key: string; name: string; points: number };
export type SmartMoney = { score: number; state: string; components: PointsComponent[]; note: string };
export type Radar = { score: number; label: string; resistance: Num; dist_to_resistance_pct: Num; components: PointsComponent[] };
export type Trap = { type: string; severity: string; title: string; evidence: string; note: string };

/** Hàng đặc trưng (features) – cũng là hàng trong danh sách /api/stocks và kết quả bộ lọc. */
export type FeatureRow = {
  ticker: string;
  name: string;
  sector: string;
  exchange: string;
  close: number;
  ref: Num;
  ceiling: Num;
  floor: Num;
  change: Num;
  change_pct: Num;
  volume: Num;
  value: Num;
  market_cap: Num;
  ai_score: Num;
  grade: string | null;
  radar_score: Num;
  smart_money_score: Num;
  smart_money_state: string | null;
  signal_type: string | null;
  signal_age: Num;
  rs20: Num;
  pe: Num;
  pb: Num;
  roe: Num;
  vol_ratio: Num;
  foreign_net_5d: Num;
  sector_score: Num;
  above_ma20: boolean | null;
  above_ma50: boolean | null;
  rsi: Num;
  [key: string]: unknown;
};

export type Overview = {
  instrument: { ticker: string; name: string; sector: string; exchange: string; shares_outstanding: Num };
  quote: { close: number; ref: Num; ceiling: Num; floor: Num; change: Num; change_pct: Num; volume: Num; value: Num; market_cap: Num; val_ma20: Num };
  rating: Rating;
  rating_history: { date: string; score: number; grade: string }[];
  trend: { short: string; mid: string; long: string };
  sector_score: Num;
  sector_phase: string | null;
  smart_money: SmartMoney;
  radar: Radar;
  traps: Trap[];
  risk_level: string;
  signal: SignalOut | null;
  features: FeatureRow & Record<string, unknown>;
};

export type CandleRow = { time: string | number; open: number; high: number; low: number; close: number; volume: number };
export type IndicatorKey =
  | "ma10" | "ma20" | "ma50" | "ma100" | "ma200" | "ema20" | "ema50" | "rsi" | "macd" | "macd_signal" | "macd_hist" | "bb_up" | "bb_mid" | "bb_lo"
  | "atr" | "adx" | "plus_di" | "minus_di" | "stoch_k" | "stoch_d" | "obv" | "mfi" | "cmf" | "vwap20" | "supertrend" | "st_dir" | "ichi_conv" | "ichi_base" | "ichi_a" | "ichi_b";
export type Indicators = Partial<Record<IndicatorKey, Num[]>>;
export type Level = { price: number; touches: number };
export type Zone = { from: string; to: string; low: number; high: number; kind: string };
export type CandlesPayload = {
  ticker: string;
  tf: string;
  candles: CandleRow[];
  indicators: Indicators;
  session?: string;
  note?: string;
  overlays?: {
    support_resistance: { support: Level[]; resistance: Level[] };
    fibonacci: Record<string, number>;
    volume_profile: { price_from: number; price_to: number; volume: number; is_poc: boolean }[];
    patterns: { pattern: string; date: string; bias: string }[];
    zones: { zones: Zone[]; breakouts: { date: string; price: number; type: string }[]; gaps: { date: string; from: number; to: number; type: string }[]; trendline: { from_date: string; to_date: string; from_price: number; to_price: number; direction: string } };
  };
};

export type FinancialBase = {
  revenue: Num;
  net_profit: Num;
  gross_margin: Num;
  net_margin: Num;
  eps: Num;
  equity: Num;
  total_assets: Num;
  roe: Num;
  roa: Num;
  roic: Num;
  debt_to_equity: Num;
  operating_cash_flow: Num;
  free_cash_flow: Num;
  current_ratio: Num;
  inventory: Num;
  receivables: Num;
  dividend_per_share: Num;
  shares_outstanding: Num;
  yoy_profit_growth: Num;
  yoy_revenue_growth: Num;
  nim?: Num;
  npl_ratio?: Num;
  casa?: Num;
  credit_growth?: Num;
  llr_coverage?: Num;
  cir?: Num;
  ldr?: Num;
};
export type Quarter = FinancialBase & { period: string; published_at: string; [key: string]: unknown };
export type TTM = FinancialBase & { ttm_profit_growth?: Num };
export type PeerRow = { ticker: string; name: string; pe: Num; pb: Num; roe: Num; profit_growth: Num; net_margin: Num; market_cap: Num; ai_score: Num; dividend_yield: Num };
export type Fundamentals = {
  ticker: string;
  kind: "bank" | "securities" | "insurance" | "general";
  ttm: TTM;
  quarters: Quarter[];
  yoy: { period: string; revenue_yoy: Num; profit_yoy: Num }[];
  annual: { year: string; revenue: number; net_profit: number; quarters: number }[];
  shareholders: Record<string, number> | null;
  dividend_history: { year: number; cash_per_share: Num; stock_pct: Num }[] | null;
  peers: PeerRow[];
  sector_median: { pe: Num; pb: Num; roe: Num };
};

export type Assumptions = {
  growth_5y: number;
  terminal_growth: number;
  discount_rate: number;
  target_pe: number;
  target_pb: number;
  payout_ratio: number;
  cost_of_equity: number;
  ev_ebitda_multiple: number;
  fcf_margin_adj: number;
};
export type ValMethod = { key: string; name: string; value: Num; inputs: Record<string, Num> };
export type Scenario = { name: string; assumptions: Assumptions; methods: ValMethod[]; fair_value: Num; price: number; upside_pct: Num; margin_of_safety_pct: Num };
export type Valuation = {
  ticker: string;
  assumptions: Assumptions;
  scenarios: { than_trong: Scenario; co_so: Scenario; tich_cuc: Scenario };
  sensitivity: { discount_deltas: number[]; rows: { growth_delta: number; values: Num[] }[] };
  note: string;
};

export type FlowRow = { date: string; close: number; volume: number; value: number; foreign_net: number; vol_ratio: Num; cmf: Num; mfi: Num; obv: number; abnormal: boolean };
export type Flow = {
  ticker: string;
  series: FlowRow[];
  smart_money: SmartMoney;
  published: { foreign_net_5d: number; foreign_net_20d: number; proprietary: Num; insider_and_major_holders: { date: string; title: string; source: string }[]; note: string };
  inferred: { buy_pressure_10d: Num; state: string; note: string };
};

export type NewsItem = {
  id: number;
  title: string;
  summary: string | null;
  source: string;
  url: string | null;
  published_at: string;
  tickers: string[] | null;
  sectors: string[] | null;
  sentiment: string | null;
  impact: Num;
  category: string | null;
  analysis: { short_term?: string; long_term?: string; ghi_chu?: string; policy_impact?: string[] } | null;
  is_demo: boolean;
};

/* ---- Bộ lọc */
export type ScreenerField = { key: string; label: string; type: "number" | "bool" | "text" };
export type PresetsPayload = { presets: { id: number; name: string; group: string; count: number }[]; fields: ScreenerField[]; sectors: string[] };
export type ScreenerRow = FeatureRow & { consolidation_days?: Num; range20?: Num; cmf?: Num; profit_growth?: Num; dividend_yield?: Num; rr_ratio?: Num; radar_label?: string | null; ret20?: Num };
export type ConditionLeaf = { field: string; op: string; value: unknown };
export type ConditionGroup = { op: "and" | "or" | "not"; children: ConditionNode[] };
export type ConditionNode = ConditionLeaf | ConditionGroup;
export type SavedScreen = { id: number; name: string; conditions: ConditionGroup; alert_enabled: boolean; shared: boolean; mine: boolean; last_matches: string[] | null };
