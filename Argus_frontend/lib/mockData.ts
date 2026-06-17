import type { Stock, OHLCV, MarketIndex, SectorPerformance, Prediction, SentimentData, TechnicalSignal, AIInsight, Portfolio, Alert } from '@/types';

// ─── Stocks — correct NSE symbols ────────────────────────────────────────────

export const mockStocks: Stock[] = [
  { symbol: 'RELIANCE',  name: 'Reliance Industries',       price: 2854.60, change: 46.20,   changePercent: 1.65,  volume: 2840000, marketCap: 19325000, pe: 28.4, high52w: 3217, low52w: 2220, sector: 'Energy' },
  { symbol: 'TCS',       name: 'Tata Consultancy Services', price: 3924.15, change: 104.80,  changePercent: 2.74,  volume: 1240000, marketCap: 14250000, pe: 31.2, high52w: 4255, low52w: 3311, sector: 'IT' },
  { symbol: 'INFY',      name: 'Infosys',                   price: 1541.30, change: -21.90,  changePercent: -1.40, volume: 1920000, marketCap: 6410000,  pe: 26.8, high52w: 1903, low52w: 1351, sector: 'IT' },
  { symbol: 'HDFCBANK',  name: 'HDFC Bank',                 price: 1652.40, change: -9.30,   changePercent: -0.56, volume: 3100000, marketCap: 12540000, pe: 19.1, high52w: 1880, low52w: 1363, sector: 'Banking' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank',                price: 1284.70, change: 18.90,   changePercent: 1.49,  volume: 4200000, marketCap: 9030000,  pe: 17.8, high52w: 1361, low52w: 954,  sector: 'Banking' },
  { symbol: 'WIPRO',     name: 'Wipro',                     price: 542.80,  change: -8.40,   changePercent: -1.52, volume: 2100000, marketCap: 2860000,  pe: 22.4, high52w: 627,  low52w: 458,  sector: 'IT' },
  { symbol: 'LT',        name: 'Larsen & Toubro',           price: 3287.20, change: 61.40,   changePercent: 1.90,  volume: 980000,  marketCap: 4510000,  pe: 32.7, high52w: 3963, low52w: 2743, sector: 'Infrastructure' },
  { symbol: 'AXISBANK',  name: 'Axis Bank',                 price: 1189.50, change: 22.70,   changePercent: 1.95,  volume: 2750000, marketCap: 3660000,  pe: 15.6, high52w: 1340, low52w: 995,  sector: 'Banking' },
  { symbol: 'MARUTI',    name: 'Maruti Suzuki',             price: 11524.00,change: -145.00, changePercent: -1.24, volume: 340000,  marketCap: 3480000,  pe: 26.3, high52w: 13680,low52w: 9825, sector: 'Auto' },
  { symbol: 'SUNPHARMA', name: 'Sun Pharmaceutical',        price: 1654.80, change: 28.60,   changePercent: 1.76,  volume: 1150000, marketCap: 3970000,  pe: 38.2, high52w: 1960, low52w: 1244, sector: 'Pharma' },
];

// ─── Indices ──────────────────────────────────────────────────────────────────

export const mockIndices: MarketIndex[] = [
  { name: 'NIFTY 50',   value: 23450.75, change: 372.40,  changePercent: 1.62,  high: 23621.00, low: 23124.50 },
  { name: 'SENSEX',     value: 77418.90, change: 1089.50, changePercent: 1.43,  high: 77892.00, low: 76380.00 },
  { name: 'BANK NIFTY', value: 50214.40, change: -218.60, changePercent: -0.43, high: 50890.00, low: 49870.00 },
];

// ─── Sectors ──────────────────────────────────────────────────────────────────

export const mockSectors: SectorPerformance[] = [
  { name: 'IT',     value: 38720, change: 824,  changePercent: 2.17,  stocks: 10 },
  { name: 'Banking',value: 50214, change: -219, changePercent: -0.43, stocks: 12 },
  { name: 'Energy', value: 27840, change: 485,  changePercent: 1.77,  stocks: 8  },
  { name: 'Pharma', value: 19820, change: 312,  changePercent: 1.60,  stocks: 15 },
  { name: 'Auto',   value: 21450, change: -284, changePercent: -1.31, stocks: 9  },
  { name: 'FMCG',   value: 54320, change: 241,  changePercent: 0.45,  stocks: 11 },
  { name: 'Infra',  value: 8940,  change: 178,  changePercent: 2.03,  stocks: 7  },
  { name: 'Metals', value: 8620,  change: -124, changePercent: -1.42, stocks: 8  },
  { name: 'Realty', value: 8210,  change: 310,  changePercent: 3.92,  stocks: 6  },
  { name: 'Media',  value: 2180,  change: -42,  changePercent: -1.89, stocks: 5  },
];

// ─── OHLCV Generator — stable, no randomness ─────────────────────────────────

export function generateOHLCV(days = 60, basePrice = 2850): OHLCV[] {
  const data: OHLCV[] = [];
  let price = basePrice;
  // Use a seeded sequence — no Math.random() to avoid hydration mismatch
  const pseudo = (i: number) => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) / 2;

  for (let i = days - 1; i >= 0; i--) {
    const volatility = price * 0.015;
    const drift      = (pseudo(i) - 0.49) * volatility;
    const open       = price;
    price            = Math.max(price + drift, price * 0.5);
    const high       = Math.max(open, price) + volatility * pseudo(i + 100) * 0.4;
    const low        = Math.min(open, price) - volatility * pseudo(i + 200) * 0.4;
    const volume     = Math.floor(1500000 + pseudo(i + 300) * 3000000);
    const d          = new Date(Date.now() - i * 86400000);

    data.push({
      timestamp: d.getTime(),
      date:      d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
      open:      parseFloat(open.toFixed(2)),
      high:      parseFloat(high.toFixed(2)),
      low:       parseFloat(low.toFixed(2)),
      close:     parseFloat(price.toFixed(2)),
      volume,
    });
  }
  return data;
}

// ─── AI / Sentiment data ──────────────────────────────────────────────────────

export const mockSentiment: SentimentData = {
  overall: 62, label: 'Greed', news: 71, social: 58, options: 55, momentum: 64,
};

export const mockPrediction: Prediction = {
  symbol: 'RELIANCE', horizon: '7D',
  targetPrice: 2980, currentPrice: 2854, confidence: 76, trend: 'BUY',
  reasoning: [
    { factor: 'RSI Momentum',    impact: 'POSITIVE', weight: 0.22,  description: 'RSI at 62.4 shows strong momentum without overbought conditions' },
    { factor: 'MACD Signal',     impact: 'POSITIVE', weight: 0.18,  description: 'Bullish MACD crossover detected on daily timeframe' },
    { factor: 'News Sentiment',  impact: 'POSITIVE', weight: 0.25,  description: '78% positive news sentiment over last 7 days' },
    { factor: 'Volume Breakout', impact: 'POSITIVE', weight: 0.20,  description: 'Volume 2.4x above 20-day average — institutional accumulation' },
    { factor: 'Macro Headwinds', impact: 'NEGATIVE', weight: -0.15, description: 'Global risk-off sentiment may limit upside' },
  ],
  generatedAt: '2024-01-15T09:00:00.000Z',
};

export const mockSignals: TechnicalSignal[] = [
  { indicator: 'RSI (14)',       value: 62.4,              signal: 'BUY',     strength: 68 },
  { indicator: 'MACD',          value: 'Bullish Crossover',signal: 'BUY',     strength: 80 },
  { indicator: 'Bollinger Bands',value: 'Mid-Band',        signal: 'NEUTRAL', strength: 50 },
  { indicator: 'EMA 20/50',     value: 'Golden Cross',     signal: 'BUY',     strength: 75 },
  { indicator: 'Stochastic',    value: 72.1,               signal: 'NEUTRAL', strength: 55 },
  { indicator: 'ADX',           value: 28.6,               signal: 'BUY',     strength: 65 },
  { indicator: 'OBV',           value: 'Rising',           signal: 'BUY',     strength: 72 },
  { indicator: 'Pivot R1',      value: 2894,               signal: 'SELL',    strength: 60 },
];

export const mockInsights: AIInsight[] = [
  { id: '1', type: 'OPPORTUNITY', title: 'RELIANCE breakout imminent',   body: 'Pattern analysis suggests 87% probability of upside breakout above ₹2,870 resistance in next 48 hours', confidence: 87, symbol: 'RELIANCE', priority: 'HIGH',   createdAt: '2024-01-15T09:00:00.000Z' },
  { id: '2', type: 'ALERT',       title: 'TCS RSI approaching overbought',body: 'RSI at 71.2 on 4H chart. Consider trailing stop-loss or partial profit booking.',                         confidence: 79, symbol: 'TCS',      priority: 'MEDIUM', createdAt: '2024-01-15T08:00:00.000Z' },
  { id: '3', type: 'RISK',        title: 'BANK NIFTY PCR alert',          body: 'PCR dropped to 0.72 — bearish options pressure building ahead of RBI policy meeting',                      confidence: 72, symbol: undefined,  priority: 'HIGH',   createdAt: '2024-01-15T07:00:00.000Z' },
  { id: '4', type: 'PREDICTION',  title: 'INFY quarterly beat expected',  body: 'ML model pricing in 73% probability of earnings beat based on deal flow and margin recovery signals',      confidence: 73, symbol: 'INFY',     priority: 'MEDIUM', createdAt: '2024-01-15T06:00:00.000Z' },
];

export const mockAlerts: Alert[] = [
  { id: '1', symbol: 'RELIANCE', type: 'BREAKOUT',      condition: 'Price crosses above', value: 2870, isActive: true,  createdAt: '2024-01-15T09:00:00.000Z' },
  { id: '2', symbol: 'TCS',      type: 'RSI_OVERBOUGHT',condition: 'RSI above',           value: 70,   isActive: true,  triggeredAt: '2024-01-15T09:00:00.000Z', createdAt: '2024-01-15T08:00:00.000Z' },
  { id: '3', symbol: 'INFY',     type: 'VOLUME_SURGE',  condition: 'Volume exceeds 3x',   value: 3,    isActive: false, createdAt: '2024-01-14T09:00:00.000Z' },
];

export const mockPortfolio: Portfolio = {
  totalInvested: 850000, currentValue: 1024800,
  totalPnl: 174800, totalPnlPercent: 20.56,
  dayPnl: 12420,    dayPnlPercent: 1.23,
  cashBalance: 125200,
  positions: [
    { symbol: 'RELIANCE',  name: 'Reliance Industries', quantity: 50,  avgCost: 2410, currentPrice: 2854.60, invested: 120500, currentValue: 142730, pnl: 22230, pnlPercent: 18.45, dayChange: 2310, sector: 'Energy' },
    { symbol: 'TCS',       name: 'TCS',                 quantity: 30,  avgCost: 3320, currentPrice: 3924.15, invested: 99600,  currentValue: 117724, pnl: 18124, pnlPercent: 18.19, dayChange: 3144, sector: 'IT' },
    { symbol: 'HDFCBANK',  name: 'HDFC Bank',           quantity: 100, avgCost: 1520, currentPrice: 1652.40, invested: 152000, currentValue: 165240, pnl: 13240, pnlPercent: 8.71,  dayChange: -930, sector: 'Banking' },
    { symbol: 'LT',        name: 'Larsen & Toubro',     quantity: 40,  avgCost: 2850, currentPrice: 3287.20, invested: 114000, currentValue: 131488, pnl: 17488, pnlPercent: 15.34, dayChange: 2456, sector: 'Infrastructure' },
    { symbol: 'SUNPHARMA', name: 'Sun Pharma',          quantity: 80,  avgCost: 1280, currentPrice: 1654.80, invested: 102400, currentValue: 132384, pnl: 29984, pnlPercent: 29.28, dayChange: 2288, sector: 'Pharma' },
  ],
};

// ─── Global markets ───────────────────────────────────────────────────────────

export const globalMarkets = [
  { name: 'USD/INR',    value: '83.42',       change: 0.18,  type: 'forex' },
  { name: 'EUR/INR',    value: '89.76',       change: -0.24, type: 'forex' },
  { name: 'Gold',       value: '₹71,240',     change: 0.85,  type: 'commodity' },
  { name: 'Silver',     value: '₹86,450',     change: 1.24,  type: 'commodity' },
  { name: 'Crude Oil',  value: '$79.40',      change: -1.12, type: 'commodity' },
  { name: 'BTC/INR',    value: '₹56,84,200',  change: 3.42,  type: 'crypto' },
  { name: 'DOW JONES',  value: '39,142',      change: 0.54,  type: 'index' },
  { name: 'NASDAQ',     value: '16,382',      change: 1.28,  type: 'index' },
];
