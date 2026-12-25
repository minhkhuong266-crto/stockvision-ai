/** Kiểu dữ liệu theo backend/app/routers/portfolio.py + analysis/portfolio.py + analysis/risk.py */

export type PortfolioListItem = {
  id: number; name: string; kind: string; cash_adjust: number; margin_debt: number; created_at: string;
  equity: number; cash: number; positions: number; unrealized: number; realized: number;
};

export type Position = {
  ticker: string; name: string; sector: string; quantity: number; avg_cost: number; price: number; market_value: number;
  unrealized: number; unrealized_pct: number; realized: number; ai_score: number | null; signal_type: string | null;
  above_ma20: boolean | null; change_pct: number | null; weight_pct: number;
};

export type Transaction = { id: number; ticker: string; side: TxSide; quantity: number; price: number; fee: number; tax: number; trade_date: string; note: string };

export type TxSide = "buy" | "sell" | "dividend_cash" | "dividend_stock" | "split" | "deposit" | "withdraw";

export const TX_SIDE_LABELS: Record<TxSide, string> = {
  buy: "Mua", sell: "Bán", dividend_cash: "Cổ tức tiền", dividend_stock: "Cổ tức cổ phiếu", split: "Chia tách / thưởng", deposit: "Nạp tiền", withdraw: "Rút tiền",
};

export type ClosedTrade = { ticker: string; date: string; pnl: number; pnl_pct: number };

export type Metrics = {
  total_return_pct?: number; vnindex_return_pct?: number; ret_day_pct?: number; ret_week_pct?: number; ret_month_pct?: number; ret_year_pct?: number;
  max_drawdown_pct?: number; sharpe?: number | null; sortino?: number | null; volatility_pct?: number;
  trades?: number; win_rate_pct?: number; avg_win?: number; avg_loss?: number; profit_factor?: number | null;
};

export type HealthComponent = { key: string; name: string; points: number };
export type Health = {
  score: number; components: HealthComponent[]; risks: string[];
  weights?: Record<string, number>; sector_weights?: Record<string, number>; cash_pct?: number; avg_correlation?: number;
};

export type CurvePoint = { date: string; equity: number; cash: number; vnindex: number };

export type StressDetail = { ticker: string; beta: number; pnl: number };
export type StressRow = { shock_pct: number; portfolio_pnl: number; portfolio_pct: number; equity_after: number; detail: StressDetail[] };

export type ExposureGuide = { max_exposure_pct: number; note: string };

export type PortfolioDetail = {
  portfolio: { id: number; name: string; kind: string; cash_adjust: number; margin_debt: number; created_at: string };
  positions: Position[]; cash: number; stock_value: number; equity: number; invested: number; unrealized: number; realized: number; dividends: number; fees: number; cash_pct: number;
  trades: ClosedTrade[]; metrics: Metrics; health: Health; transactions: Transaction[]; equity_curve: CurvePoint[]; stress: StressRow[]; exposure_guide: ExposureGuide;
};

/** Điểm tối đa từng thành phần Portfolio Health (theo công thức backend analysis/portfolio.py::health_score) */
export const HEALTH_MAX: Record<string, number> = { tap_trung_co_phieu: 20, tap_trung_nganh: 15, tuong_quan: 15, thanh_khoan: 10, don_bay: 10, xu_huong: 15, thi_truong: 15 };

export const HEALTH_EXPLAIN: Record<string, string> = {
  tap_trung_co_phieu: "Đo bằng chỉ số HHI của tỷ trọng các mã; một mã trên 35% tài sản bị cảnh báo.",
  tap_trung_nganh: "Ngành lớn nhất trên 40% bắt đầu trừ điểm, trên 50% bị cảnh báo.",
  tuong_quan: "Tương quan trung bình lợi suất 120 phiên giữa các mã; trên 0,3 trừ điểm, trên 0,6 là đa dạng hóa kém.",
  thanh_khoan: "Giá trị nắm giữ một mã lớn hơn 5% GTGD bình quân 20 phiên sẽ khó thoát nhanh.",
  don_bay: "Dư nợ margin so với tổng tài sản; trên 30% bị cảnh báo.",
  xu_huong: "Tỷ trọng các mã đang nằm dưới MA50 càng lớn, điểm càng thấp.",
  thi_truong: "Theo Market Health Score; dưới 41 điểm là rủi ro thị trường cao.",
};

export type FeesInfo = { fee_rate: number; sell_tax_rate: number; lot_size: number };
