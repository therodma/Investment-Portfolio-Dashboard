export interface User {
  id: string;
  email: string;
  name: string;
  username?: string;
  createdAt: string;
  cashBalance?: number;
  currency?: string;
  riskTolerance?: 'Conservative' | 'Moderate' | 'Aggressive';
  investmentGoal?: 'Long-term Growth' | 'Dividend Income' | 'Capital Preservation' | 'Aggressive Growth';
  bio?: string;
  targetHorizon?: string;
}

export interface Holding {
  id: string;
  portfolioId: string;
  ticker: string;
  companyName: string;
  shares: number;
  purchasePrice: number;
  currentPrice: number;
  sector: string;
  assetType: 'stock' | 'etf';
  totalValue: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  dailyGainLoss: number;
  dailyGainLossPercent: number;
  allocationPercent: number;
  addedAt: string;
}

export type TransactionType = 'BUY' | 'SELL' | 'DEPOSIT' | 'WITHDRAWAL' | 'DIVIDEND' | 'SPLIT';

export interface PortfolioTransaction {
  id: string;
  portfolioId: string;
  type: TransactionType;
  date: string; // YYYY-MM-DD
  ticker?: string;
  shares?: number;
  price?: number;
  amount: number; // positive for inflows/dividends/buys, negative for withdrawals/sells as cash flow context
  splitRatio?: number;
  note?: string;
  createdAt: string;
}

export interface StockDetail {
  ticker: string;
  name: string;
  sector: string;
  assetType: 'stock' | 'etf';
  price: number;
  changeDay: number;
  changeDayPercent: number;
  marketCap: number; // in billions/trillions
  peRatio: number | null;
  dividendYield: number; // percent
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  description: string;
  avgVolume: string;
  historicalPrices: { date: string; price: number }[];
}

export interface Portfolio {
  id: string;
  userId: string;
  name: string;
  holdings: Holding[];
  transactions?: PortfolioTransaction[];
  totalValue: number;
  totalCost: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  dailyGainLoss: number;
  dailyGainLossPercent: number;
  holdingsCount: number;
  updatedAt: string;
}

export interface SectorAllocation {
  sector: string;
  value: number;
  percentage: number;
  color: string;
}

export interface PortfolioAllocation {
  ticker: string;
  companyName: string;
  value: number;
  percentage: number;
  color: string;
}

export interface ValueHistoryPoint {
  date: string;
  value: number;
  cost: number;
}

export interface AISummaryRequest {
  portfolioId: string;
  focus?: 'general' | 'diversification' | 'risk' | 'dividends';
}

export interface AISummaryResponse {
  summary: string;
  keyPoints: string[];
  diversificationScore: number; // 0 - 100
  riskLevel: 'Low' | 'Moderate' | 'High';
  topConcentration: { ticker: string; percentage: number };
  generatedAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

// -------------------------------------------------------------
// QUANTITATIVE ANALYTICS & FINANCIAL ENGINEERING TYPES
// -------------------------------------------------------------

export type AnalysisPeriod = '1M' | '3M' | '6M' | 'YTD' | '1Y' | '3Y' | '5Y' | 'MAX';

export interface DataFreshnessMeta {
  source: string;
  dataType: 'delayed_intraday_and_eod_historical' | 'cached_historical';
  fetchedAt: string;
  tradingDaysAligned: number;
  startDate: string | null;
  endDate: string | null;
  missingObservationsHandled: number;
  riskFreeRateAnnualPct: number;
  riskFreeRateSource: string;
  executionMs: number;
}

export interface AssetPerformanceMetric {
  ticker: string;
  companyName: string;
  sector: string;
  weightPct: number;
  marketValue: number;
  costBasis: number;
  unrealizedGainLoss: number;
  unrealizedReturnPct: number;
  periodReturnPct: number | null;
  annualizedReturnPct: number | null;
  annualizedVolatilityPct: number | null;
  dividendYieldPct: number;
  estimatedAnnualDividendIncome: number;
  contributionToReturnPct: number | null;
}

export interface MonthlyReturnCell {
  year: number;
  month: number;
  label: string;
  returnPct: number;
}

export interface QuantPerformanceResponse {
  summary: {
    totalValue: number;
    totalCost: number;
    unrealizedGainLoss: number;
    unrealizedGainLossPct: number;
    dailyReturnPct: number | null;
    monthlyReturnPct: number | null;
    cumulativeReturnPct: number | null;
    annualizedReturnPct: number | null;
    cagrPct: number | null;
    timeWeightedReturnPct: number | null;
    moneyWeightedReturnPct: number | null;
    mwrStatus: string;
    estimatedAnnualDividendIncome: number;
    portfolioDividendYieldPct: number;
    hhi: number;
    hhiNormalized: number;
    effectiveHoldings: number;
    topHoldingWeightPct: number;
    top3ConcentrationPct: number;
    concentrationLabel: 'Low' | 'Moderate' | 'High';
  };
  assets: AssetPerformanceMetric[];
  sectorAllocation: { sector: string; weightPct: number; value: number }[];
  returnSeries: { date: string; portfolioIndex: number; dailyReturnPct: number; cumulativeReturnPct: number }[];
  monthlyReturns: MonthlyReturnCell[];
  methodology: {
    summary: string;
    assumptions: string[];
    limitations: string[];
  };
  meta: DataFreshnessMeta;
}

export interface QuantRiskResponse {
  metrics: {
    annualizedVolatilityPct: number | null;
    dailyStdDevPct: number | null;
    monthlyStdDevPct: number | null;
    downsideDeviationPct: number | null;
    sharpeRatio: number | null;
    sortinoRatio: number | null;
    treynorRatio: number | null;
    maxDrawdownPct: number | null;
    maxDrawdownPeakDate: string | null;
    maxDrawdownTroughDate: string | null;
    maxDrawdownRecoveryDate: string | null;
    currentDrawdownPct: number | null;
    beta: number | null;
    jensensAlphaPct: number | null;
    historicalVarPct: number | null;
    parametricVarPct: number | null;
    historicalCvarPct: number | null;
    parametricCvarPct: number | null;
    historicalVarDollars: number | null;
    parametricVarDollars: number | null;
    historicalCvarDollars: number | null;
    trackingErrorPct: number | null;
    informationRatio: number | null;
  };
  drawdownSeries: { date: string; drawdownPct: number }[];
  returnDistribution: { bucket: string; midpointPct: number; count: number }[];
  classifications: {
    historicalObservations: string[];
    statisticalEstimates: string[];
    forwardAssumptions: string[];
  };
  config: {
    period: AnalysisPeriod;
    benchmark: string;
    riskFreeRatePct: number;
    confidenceLevel: number;
  };
  meta: DataFreshnessMeta;
}

export interface BenchmarkComparisonResponse {
  benchmark: {
    ticker: string;
    name: string;
  };
  metrics: {
    portfolioCumulativePct: number;
    benchmarkCumulativePct: number;
    excessReturnPct: number;
    portfolioCagrPct: number | null;
    benchmarkCagrPct: number | null;
    portfolioVolPct: number;
    benchmarkVolPct: number;
    relativeVolRatio: number | null;
    portfolioSharpe: number | null;
    benchmarkSharpe: number | null;
    beta: number | null;
    jensensAlphaPct: number | null;
    trackingErrorPct: number | null;
    informationRatio: number | null;
    portfolioMaxDrawdownPct: number;
    benchmarkMaxDrawdownPct: number;
    correlation: number | null;
    upCapturePct: number | null;
    downCapturePct: number | null;
  };
  series: {
    date: string;
    portfolioIndexed: number;
    benchmarkIndexed: number;
    excessPct: number;
    portfolioDrawdownPct: number;
    benchmarkDrawdownPct: number;
    relativeDrawdownPct: number;
  }[];
  rollingSeries: {
    date: string;
    rollingBeta: number | null;
    rollingAlphaPct: number | null;
    rollingTrackingErrorPct: number | null;
  }[];
  meta: DataFreshnessMeta;
}

export interface DiversificationAnalysisResponse {
  tickers: string[];
  correlationMatrix: number[][];
  covarianceMatrixAnnualized: number[][];
  rollingCorrelations: {
    pair: string;
    series: { date: string; correlation: number }[];
  }[];
  riskContributions: {
    ticker: string;
    weightPct: number;
    standaloneVolPct: number;
    marginalRiskPct: number;
    componentRiskPct: number;
    riskContributionPct: number;
  }[];
  summary: {
    portfolioVolatilityPct: number;
    weightedAvgVolatilityPct: number;
    diversificationBenefitPct: number;
    diversificationRatio: number;
    averagePairwiseCorrelation: number | null;
    highlyCorrelatedPairs: { pair: string; correlation: number }[];
    sectorConcentration: { sector: string; weightPct: number }[];
  };
  education: string;
  meta: DataFreshnessMeta;
}

export interface OptimizationPortfolioResult {
  name: string;
  weights: Record<string, number>; // percentages 0-100
  expectedReturnPct: number;
  volatilityPct: number;
  sharpeRatio: number;
}

export interface PortfolioOptimizationResponse {
  tickers: string[];
  current: OptimizationPortfolioResult;
  minVariance: OptimizationPortfolioResult;
  maxSharpe: OptimizationPortfolioResult;
  equalWeight: OptimizationPortfolioResult;
  riskParity: OptimizationPortfolioResult;
  efficientFrontier: { expectedReturnPct: number; volatilityPct: number; sharpeRatio: number }[];
  proposedChanges: {
    ticker: string;
    currentWeightPct: number;
    minVarWeightPct: number;
    maxSharpeWeightPct: number;
    riskParityWeightPct: number;
    deltaMaxSharpePct: number;
    deltaRiskParityPct: number;
  }[];
  constraints: {
    longOnly: boolean;
    maxWeightPct: number;
    riskFreeRatePct: number;
  };
  methodology: {
    explanation: string;
    limitations: string[];
  };
  meta: DataFreshnessMeta;
}

export interface BacktestRequest {
  portfolioId: string;
  initialCapital: number;
  startDate: string;
  endDate: string;
  rebalanceFrequency: 'none' | 'monthly' | 'quarterly' | 'annual';
  strategy: 'current' | 'equal_weight' | 'min_variance' | 'max_sharpe' | 'risk_parity' | 'custom';
  customWeights?: Record<string, number>;
  recurringContribution: number;
  transactionCostBps: number;
  benchmarkTicker: string;
  reinvestDividends: boolean;
}

export interface BacktestResponse {
  summary: {
    initialCapital: number;
    totalContributed: number;
    finalValue: number;
    benchmarkFinalValue: number;
    cumulativeReturnPct: number;
    benchmarkCumulativeReturnPct: number;
    annualizedReturnPct: number;
    benchmarkAnnualizedReturnPct: number;
    volatilityPct: number;
    sharpeRatio: number | null;
    maxDrawdownPct: number;
    benchmarkMaxDrawdownPct: number;
    totalTransactionCosts: number;
    annualizedTurnoverPct: number;
    rebalanceCount: number;
    dividendsReinvestedTotal: number;
  };
  allocationsUsed: Record<string, number>;
  equityCurve: {
    date: string;
    portfolioValue: number;
    benchmarkValue: number;
    investedCapital: number;
    drawdownPct: number;
  }[];
  disclosures: string[];
  meta: DataFreshnessMeta;
}

export interface MonteCarloRequest {
  portfolioId: string;
  initialValue: number;
  horizonYears: number;
  simulations: 1000 | 5000 | 10000;
  monthlyContribution: number;
  expectedReturnOverridePct?: number | null;
  volatilityOverridePct?: number | null;
  inflationRatePct: number;
  goalAmount: number;
  seed: number;
  adjustForInflation: boolean;
}

export interface MonteCarloResponse {
  summary: {
    simulations: number;
    horizonYears: number;
    totalContributions: number;
    medianTerminalValue: number;
    meanTerminalValue: number;
    bestCaseValue: number;
    worstCaseValue: number;
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
    goalProbabilityPct: number;
    lossProbabilityPct: number;
    assumedPortfolioReturnPct: number;
    assumedPortfolioVolatilityPct: number;
    correlationMethod: string;
  };
  fanChart: {
    year: number;
    label: string;
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
    contributions: number;
  }[];
  samplePaths: { year: number; [key: string]: number }[];
  histogram: { binLabel: string; count: number; pct: number; isLoss: boolean }[];
  disclaimer: string;
  executionMs: number;
}

export interface ScenarioRequest {
  portfolioId: string;
  scenarioType: 'preset' | 'custom' | 'historical';
  presetId?: string;
  customShocks?: {
    marketShockPct?: number;
    sectorShocksPct?: Record<string, number>;
    tickerShocksPct?: Record<string, number>;
  };
  historicalCrisisId?: 'gfc_2008' | 'covid_2020' | 'downturn_2022';
}

export interface ScenarioResponse {
  scenarioName: string;
  methodClassification: 'Hypothetical Price Shock' | 'Beta-Implied Factor Shock' | 'Historical Replay';
  description: string;
  methodologyNote: string;
  currentPortfolioValue: number;
  projectedPortfolioValue: number;
  dollarImpact: number;
  percentImpact: number;
  holdingsImpact: {
    ticker: string;
    companyName: string;
    sector: string;
    currentValue: number;
    projectedValue: number;
    dollarChange: number;
    shockAppliedPct: number;
    betaUsed: number | null;
    basis: string;
  }[];
  sectorImpact: {
    sector: string;
    currentValue: number;
    projectedValue: number;
    dollarChange: number;
    percentChange: number;
  }[];
  unavailableTickers?: string[];
  crisisPeriod?: { startDate: string; endDate: string };
}

export interface FundamentalMetrics {
  ticker: string;
  name: string;
  sector: string;
  assetType: 'stock' | 'etf';
  price: number;
  changeDayPercent: number;
  marketCap: number | null;
  trailingPE: number | null;
  forwardPE: number | null;
  pegRatio: number | null;
  priceToSales: number | null;
  priceToBook: number | null;
  evToEbitda: number | null;
  revenueGrowthYoYPct: number | null;
  earningsGrowthYoYPct: number | null;
  roePct: number | null;
  roicPct: number | null;
  operatingMarginPct: number | null;
  netMarginPct: number | null;
  freeCashFlow: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  dividendPayoutRatioPct: number | null;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  historicalAnnuals: {
    fiscalYear: string;
    revenue: number | null;
    operatingIncome: number | null;
    netIncome: number | null;
    freeCashFlow: number | null;
    eps: number | null;
    netMarginPct: number | null;
  }[];
  dataSources: string[];
  unavailableNotes: Record<string, string>;
}

export interface AIQuantReportResponse {
  executiveSummary: string;
  performanceAnalysis: string;
  riskAssessment: string;
  diversificationAndCorrelation: string;
  optimizationAndSimulationCommentary: string;
  actionableConsiderations: string[];
  disclaimer: string;
  modelUsed: string;
  deterministicSnapshotUsed: Record<string, unknown>;
  generatedAt: string;
}
