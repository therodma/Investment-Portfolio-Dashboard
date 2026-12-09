import { Request, Response, Router } from 'express';
import {
  AnalysisPeriod,
  BacktestResponse,
  BenchmarkComparisonResponse,
  DataFreshnessMeta,
  DiversificationAnalysisResponse,
  MonteCarloResponse,
  Portfolio,
  PortfolioOptimizationResponse,
  QuantPerformanceResponse,
  QuantRiskResponse,
  ScenarioResponse,
  TransactionType,
} from '../../src/types.js';
import { db } from '../db.js';
import { generateAIQuantReport } from './aiService.js';
import {
  BENCHMARK_CATALOG,
  fetchHistoricalSeries,
  fetchMultipleHistoricalSeries,
  fetchRiskFreeRate,
  HistoricalSeries,
  resolvePeriodDates,
} from './marketData.js';
import { runPythonQuantTask } from './pythonBridge.js';
import { fetchFundamentalMetrics } from './secEdgar.js';

const VALID_PERIODS = new Set<AnalysisPeriod>(['1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'MAX']);
const TICKER_REGEX = /^[A-Z0-9.\-^]{1,12}$/;
const VALID_TX_TYPES = new Set<TransactionType>(['BUY', 'SELL', 'DEPOSIT', 'WITHDRAWAL', 'DIVIDEND', 'SPLIT']);

const PEER_GROUPS: Record<string, string[]> = {
  AAPL: ['MSFT', 'GOOGL', 'NVDA'],
  MSFT: ['AAPL', 'GOOGL', 'AMZN'],
  NVDA: ['AMD', 'AVGO', 'INTC'],
  AMD: ['NVDA', 'INTC', 'QCOM'],
  GOOGL: ['META', 'MSFT', 'AMZN'],
  META: ['GOOGL', 'SNAP', 'MSFT'],
  AMZN: ['MSFT', 'WMT', 'GOOGL'],
  TSLA: ['F', 'GM', 'RIVN'],
  JPM: ['BAC', 'GS', 'WFC'],
  JNJ: ['LLY', 'PFE', 'MRK'],
  WMT: ['COST', 'TGT', 'AMZN'],
  XOM: ['CVX', 'COP', 'SLB'],
  SPY: ['VOO', 'VTI', 'QQQ'],
  QQQ: ['SPY', 'IWM', 'VTI'],
};

// Lightweight per-IP sliding window rate limiter for heavy quantitative routes
const RATE_BUCKETS = new Map<string, number[]>();
function checkRateLimit(req: Request, maxReqs = 90, windowMs = 60_000): boolean {
  const key = req.ip || 'local';
  const now = Date.now();
  const prev = (RATE_BUCKETS.get(key) || []).filter((ts) => now - ts < windowMs);
  if (prev.length >= maxReqs) {
    RATE_BUCKETS.set(key, prev);
    return false;
  }
  prev.push(now);
  RATE_BUCKETS.set(key, prev);
  return true;
}

function getAuthenticatedUserId(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer token_')) {
    const tokenPayload = authHeader.replace('Bearer token_', '');
    const userById = db.findUserById(tokenPayload);
    if (userById) return userById.id;
    const userByIdf = db.findUserByIdentifier(tokenPayload);
    if (userByIdf) return userByIdf.id;
  }
  return null;
}

async function authorizePortfolio(
  req: Request,
  res: Response,
  portfolioId: string
): Promise<Portfolio | null> {
  const userId = getAuthenticatedUserId(req);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required to access portfolio analytics.' });
    return null;
  }
  const portfolio = await db.getPortfolioById(portfolioId);
  if (!portfolio) {
    res.status(404).json({ error: 'Portfolio not found.' });
    return null;
  }
  if (portfolio.userId !== userId) {
    res.status(403).json({ error: 'Access denied: you do not own this portfolio.' });
    return null;
  }
  return portfolio;
}

function parsePeriod(raw: unknown, fallback: AnalysisPeriod = '1Y'): AnalysisPeriod {
  const s = String(raw || fallback).toUpperCase() as AnalysisPeriod;
  return VALID_PERIODS.has(s) ? s : fallback;
}

function sanitizeTicker(raw: unknown, fallback = 'SPY'): string | null {
  const s = String(raw || fallback).trim().toUpperCase();
  return TICKER_REGEX.test(s) ? s : null;
}

function mapSeriesToBarsPayload(seriesMap: Record<string, HistoricalSeries>) {
  const barsOut: Record<string, { date: string; close: number; adjClose: number }[]> = {};
  const divsOut: Record<string, { date: string; amount: number }[]> = {};
  const yieldsOut: Record<string, number> = {};
  let latestFetchedAt = new Date().toISOString();
  let source = 'Yahoo Finance v8 Historical Market Feed';
  let dataType: 'delayed_intraday_and_eod_historical' | 'cached_historical' = 'delayed_intraday_and_eod_historical';

  for (const [ticker, s] of Object.entries(seriesMap)) {
    barsOut[ticker] = s.bars.map((b) => ({ date: b.date, close: b.close, adjClose: b.adjClose }));
    divsOut[ticker] = s.dividends;
    yieldsOut[ticker] = s.trailingDividendYieldPct;
    latestFetchedAt = s.fetchedAt;
    source = s.source;
    if (s.dataType === 'cached_historical') dataType = 'cached_historical';
  }

  return { barsOut, divsOut, yieldsOut, latestFetchedAt, source, dataType };
}

function finalizeMeta(
  meta: Partial<DataFreshnessMeta> | undefined,
  defaults: {
    source: string;
    dataType: 'delayed_intraday_and_eod_historical' | 'cached_historical';
    fetchedAt: string;
    riskFreeRateAnnualPct: number;
    riskFreeRateSource: string;
  },
  executionMs: number
): DataFreshnessMeta {
  return {
    source: meta?.source || defaults.source,
    dataType: meta?.dataType || defaults.dataType,
    fetchedAt: meta?.fetchedAt || defaults.fetchedAt,
    tradingDaysAligned: meta?.tradingDaysAligned ?? 0,
    startDate: meta?.startDate ?? null,
    endDate: meta?.endDate ?? null,
    missingObservationsHandled: meta?.missingObservationsHandled ?? 0,
    riskFreeRateAnnualPct: meta?.riskFreeRateAnnualPct ?? defaults.riskFreeRateAnnualPct,
    riskFreeRateSource: meta?.riskFreeRateSource || defaults.riskFreeRateSource,
    executionMs,
  };
}

export function createQuantRouter(): Router {
  const router = Router();

  const handleRouteError = (res: Response, label: string, err: any) => {
    console.error(`[QuantRouter] ${label} error:`, err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : `Failed to process ${label}.`,
      });
    }
  };

  // -------------------------------------------------------------
  // Transaction Ledger APIs (Deposits, Withdrawals, Buys, Sells, Dividends, Splits)
  // -------------------------------------------------------------
  router.get('/portfolios/:id/transactions', async (req: Request, res: Response) => {
    try {
      const portfolio = await authorizePortfolio(req, res, req.params.id);
      if (!portfolio) return;
      res.json(db.getTransactions(portfolio.id));
    } catch (err) {
      handleRouteError(res, 'transactions fetch', err);
    }
  });

  router.post('/portfolios/:id/transactions', async (req: Request, res: Response) => {
    try {
      const portfolio = await authorizePortfolio(req, res, req.params.id);
      if (!portfolio) return;

      const { type, date, ticker, shares, price, amount, splitRatio, note } = req.body || {};
      const txType = String(type || '').toUpperCase() as TransactionType;
      if (!VALID_TX_TYPES.has(txType)) {
        res.status(400).json({ error: 'Invalid transaction type.' });
        return;
      }

      const dateStr = String(date || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
        return;
      }

      const numAmount = Number(amount ?? 0);
      if (!Number.isFinite(numAmount) || numAmount < 0) {
        res.status(400).json({ error: 'Transaction amount must be a non-negative finite number.' });
        return;
      }

      let cleanTicker: string | undefined;
      if (ticker) {
        const parsed = sanitizeTicker(ticker, '');
        if (!parsed) {
          res.status(400).json({ error: 'Invalid ticker format.' });
          return;
        }
        cleanTicker = parsed;
      }

      const numShares = shares !== undefined && shares !== null && shares !== '' ? Number(shares) : undefined;
      const numPrice = price !== undefined && price !== null && price !== '' ? Number(price) : undefined;
      const numSplit = splitRatio !== undefined && splitRatio !== null && splitRatio !== '' ? Number(splitRatio) : undefined;

      if (txType === 'SPLIT' && (!numSplit || !Number.isFinite(numSplit) || numSplit <= 0)) {
        res.status(400).json({ error: 'Split ratio must be greater than 0.' });
        return;
      }

      const tx = db.addTransaction(portfolio.id, {
        type: txType,
        date: dateStr,
        ticker: cleanTicker,
        shares: numShares,
        price: numPrice,
        amount: numAmount,
        splitRatio: numSplit,
        note: typeof note === 'string' ? note.slice(0, 240) : '',
      });

      res.status(201).json({
        transaction: tx,
        transactions: db.getTransactions(portfolio.id),
        portfolio: await db.getPortfolioById(portfolio.id),
      });
    } catch (err) {
      handleRouteError(res, 'transaction creation', err);
    }
  });

  router.delete('/portfolios/:id/transactions/:txId', async (req: Request, res: Response) => {
    try {
      const portfolio = await authorizePortfolio(req, res, req.params.id);
      if (!portfolio) return;
      const deleted = db.deleteTransaction(portfolio.id, req.params.txId);
      if (!deleted) {
        res.status(404).json({ error: 'Transaction not found.' });
        return;
      }
      res.json({ transactions: db.getTransactions(portfolio.id) });
    } catch (err) {
      handleRouteError(res, 'transaction deletion', err);
    }
  });

  // -------------------------------------------------------------
  // 1. Quantitative Portfolio Performance & Concentration
  // -------------------------------------------------------------
  router.get('/quant/performance', async (req: Request, res: Response) => {
    try {
      const portfolioId = String(req.query.portfolioId || '');
      const portfolio = await authorizePortfolio(req, res, portfolioId);
      if (!portfolio) return;

      const period = parsePeriod(req.query.period, '1Y');
      const { startDate, endDate } = resolvePeriodDates(period);
      const tickers = portfolio.holdings.map((h) => h.ticker);

      const [seriesMap, rfInfo] = await Promise.all([
        tickers.length > 0 ? fetchMultipleHistoricalSeries(tickers, startDate, endDate) : Promise.resolve({}),
        fetchRiskFreeRate(),
      ]);

      const { barsOut, yieldsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfInfo.annualRatePct,
        riskFreeRateSource: rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<QuantPerformanceResponse>('performance', {
        holdings: portfolio.holdings,
        transactions: portfolio.transactions || [],
        seriesMap: barsOut,
        dividendYields: yieldsOut,
        meta: baseMeta,
      });

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);

      res.json(result);
    } catch (err) {
      handleRouteError(res, 'performance analytics', err);
    }
  });

  // -------------------------------------------------------------
  // 2. Portfolio Risk Analytics
  // -------------------------------------------------------------
  router.get('/quant/risk', async (req: Request, res: Response) => {
    try {
      const portfolioId = String(req.query.portfolioId || '');
      const portfolio = await authorizePortfolio(req, res, portfolioId);
      if (!portfolio) return;

      const period = parsePeriod(req.query.period, '1Y');
      const benchmark = sanitizeTicker(req.query.benchmark, 'SPY');
      if (!benchmark) {
        res.status(400).json({ error: 'Invalid benchmark ticker.' });
        return;
      }

      const rfInfo = await fetchRiskFreeRate();
      const rfParam = req.query.rf !== undefined ? Number(req.query.rf) : rfInfo.annualRatePct;
      let confidence = req.query.confidence !== undefined ? Number(req.query.confidence) : 0.95;
      if (Number.isFinite(confidence) && confidence > 1 && confidence < 100) {
        confidence = confidence / 100;
      }

      if (!Number.isFinite(rfParam) || rfParam < 0 || rfParam > 30) {
        res.status(400).json({ error: 'Risk-free rate must be between 0% and 30%.' });
        return;
      }
      if (!Number.isFinite(confidence) || confidence <= 0.5 || confidence >= 0.999) {
        res.status(400).json({ error: 'Confidence level must be between 0.50 and 0.999.' });
        return;
      }

      const { startDate, endDate } = resolvePeriodDates(period);
      const tickers = Array.from(new Set([...portfolio.holdings.map((h) => h.ticker), benchmark]));
      const seriesMap = portfolio.holdings.length > 0 ? await fetchMultipleHistoricalSeries(tickers, startDate, endDate) : {};
      const { barsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfParam,
        riskFreeRateSource: req.query.rf !== undefined ? 'User-configured annual risk-free rate' : rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<QuantRiskResponse>('risk', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        benchmark,
        riskFreeRatePct: rfParam,
        confidenceLevel: confidence,
        period,
        meta: baseMeta,
      });

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'risk analytics', err);
    }
  });

  // -------------------------------------------------------------
  // 3. Benchmark Comparison
  // -------------------------------------------------------------
  router.get('/quant/benchmark', async (req: Request, res: Response) => {
    try {
      const portfolioId = String(req.query.portfolioId || '');
      const portfolio = await authorizePortfolio(req, res, portfolioId);
      if (!portfolio) return;

      const period = parsePeriod(req.query.period, '1Y');
      const benchmark = sanitizeTicker(req.query.benchmark, 'SPY');
      if (!benchmark) {
        res.status(400).json({ error: 'Invalid benchmark ticker.' });
        return;
      }

      const { startDate, endDate } = resolvePeriodDates(period);
      const tickers = Array.from(new Set([...portfolio.holdings.map((h) => h.ticker), benchmark]));
      const [seriesMap, rfInfo] = await Promise.all([
        portfolio.holdings.length > 0 ? fetchMultipleHistoricalSeries(tickers, startDate, endDate) : Promise.resolve({}),
        fetchRiskFreeRate(),
      ]);

      if (portfolio.holdings.length > 0 && !seriesMap[benchmark]) {
        res.status(404).json({ error: `Unable to load historical data for benchmark '${benchmark}'.` });
        return;
      }

      const { barsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);
      const catalogMeta = BENCHMARK_CATALOG[benchmark];
      const benchmarkName = catalogMeta?.name || seriesMap[benchmark]?.name || benchmark;

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfInfo.annualRatePct,
        riskFreeRateSource: rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<BenchmarkComparisonResponse>('benchmark', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        benchmark,
        benchmarkName,
        riskFreeRatePct: rfInfo.annualRatePct,
        meta: baseMeta,
      });

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'benchmark comparison', err);
    }
  });

  // -------------------------------------------------------------
  // 4. Correlation & Diversification Analysis
  // -------------------------------------------------------------
  router.get('/quant/diversification', async (req: Request, res: Response) => {
    try {
      const portfolioId = String(req.query.portfolioId || '');
      const portfolio = await authorizePortfolio(req, res, portfolioId);
      if (!portfolio) return;

      const period = parsePeriod(req.query.period, '1Y');
      const { startDate, endDate } = resolvePeriodDates(period);
      const tickers = portfolio.holdings.map((h) => h.ticker);

      const [seriesMap, rfInfo] = await Promise.all([
        tickers.length > 0 ? fetchMultipleHistoricalSeries(tickers, startDate, endDate) : Promise.resolve({}),
        fetchRiskFreeRate(),
      ]);
      const { barsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfInfo.annualRatePct,
        riskFreeRateSource: rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<DiversificationAnalysisResponse>('diversification', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        meta: baseMeta,
      });

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'diversification analysis', err);
    }
  });

  // -------------------------------------------------------------
  // 5. Modern Portfolio Theory Optimization
  // -------------------------------------------------------------
  router.get('/quant/optimize', async (req: Request, res: Response) => {
    try {
      const portfolioId = String(req.query.portfolioId || '');
      const portfolio = await authorizePortfolio(req, res, portfolioId);
      if (!portfolio) return;

      const period = parsePeriod(req.query.period, '3Y');
      const maxWeight = req.query.maxWeight !== undefined ? Number(req.query.maxWeight) : 40;
      const rfInfo = await fetchRiskFreeRate();
      const rf = req.query.rf !== undefined ? Number(req.query.rf) : rfInfo.annualRatePct;

      if (!Number.isFinite(maxWeight) || maxWeight < 5 || maxWeight > 100) {
        res.status(400).json({ error: 'Maximum weight cap must be between 5% and 100%.' });
        return;
      }

      const { startDate, endDate } = resolvePeriodDates(period);
      const tickers = portfolio.holdings.map((h) => h.ticker);
      const seriesMap = tickers.length > 0 ? await fetchMultipleHistoricalSeries(tickers, startDate, endDate) : {};
      const { barsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rf,
        riskFreeRateSource: req.query.rf !== undefined ? 'User-configured risk-free rate' : rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<PortfolioOptimizationResponse>('optimize', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        riskFreeRatePct: rf,
        maxWeightPct: maxWeight,
        meta: baseMeta,
      });

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'portfolio optimization', err);
    }
  });

  // -------------------------------------------------------------
  // 6. Historical Strategy Backtesting
  // -------------------------------------------------------------
  router.post('/quant/backtest', async (req: Request, res: Response) => {
    try {
      if (!checkRateLimit(req, 60, 60_000)) {
        res.status(429).json({ error: 'Too many backtest requests. Please wait a few seconds.' });
        return;
      }

      const body = req.body || {};
      const portfolio = await authorizePortfolio(req, res, String(body.portfolioId || ''));
      if (!portfolio) return;

      const initialCapital = Number(body.initialCapital ?? 10000);
      const startDate = String(body.startDate || '').slice(0, 10);
      const endDate = String(body.endDate || new Date().toISOString().split('T')[0]).slice(0, 10);
      const rebalanceFrequency = String(body.rebalanceFrequency || 'quarterly').toLowerCase();
      const strategy = String(body.strategy || 'current').toLowerCase();
      const recurringContribution = Number(body.recurringContribution ?? 0);
      const transactionCostBps = Number(body.transactionCostBps ?? 5);
      const benchmarkTicker = sanitizeTicker(body.benchmarkTicker, 'SPY');
      const reinvestDividends = body.reinvestDividends !== false;

      if (!benchmarkTicker) {
        res.status(400).json({ error: 'Invalid benchmark ticker.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate >= endDate) {
        res.status(400).json({ error: 'Start date must precede end date in YYYY-MM-DD format.' });
        return;
      }
      if (!Number.isFinite(initialCapital) || initialCapital < 100 || initialCapital > 1_000_000_000) {
        res.status(400).json({ error: 'Initial capital must be between $100 and $1B.' });
        return;
      }
      if (!Number.isFinite(transactionCostBps) || transactionCostBps < 0 || transactionCostBps > 500) {
        res.status(400).json({ error: 'Transaction cost must be between 0 and 500 bps.' });
        return;
      }

      const tickers = Array.from(new Set([...portfolio.holdings.map((h) => h.ticker), benchmarkTicker]));
      const [seriesMap, rfInfo] = await Promise.all([
        fetchMultipleHistoricalSeries(tickers, startDate, endDate),
        fetchRiskFreeRate(),
      ]);

      const { barsOut, divsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);

      const baseMeta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfInfo.annualRatePct,
        riskFreeRateSource: rfInfo.source,
      };

      const { result, executionMs } = await runPythonQuantTask<BacktestResponse>('backtest', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        dividendsMap: divsOut,
        benchmarkTicker,
        initialCapital,
        rebalanceFrequency,
        strategy,
        customWeights: body.customWeights || {},
        recurringContribution: Math.max(0, recurringContribution),
        transactionCostBps,
        reinvestDividends,
        riskFreeRatePct: rfInfo.annualRatePct,
        meta: baseMeta,
      });

      if ((result as any).error) {
        res.status(400).json({ error: (result as any).error });
        return;
      }

      result.meta = finalizeMeta(result.meta, baseMeta, executionMs);
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'strategy backtesting', err);
    }
  });

  // -------------------------------------------------------------
  // 7. Monte Carlo Simulation
  // -------------------------------------------------------------
  router.post('/quant/monte-carlo', async (req: Request, res: Response) => {
    try {
      if (!checkRateLimit(req, 45, 60_000)) {
        res.status(429).json({ error: 'Simulation rate limit reached. Please wait briefly.' });
        return;
      }

      const body = req.body || {};
      const portfolio = await authorizePortfolio(req, res, String(body.portfolioId || ''));
      if (!portfolio) return;

      const initialValue = Number(body.initialValue ?? Math.max(1000, portfolio.totalValue || 10000));
      const horizonYears = Number(body.horizonYears ?? 10);
      const simulations = Number(body.simulations ?? 1000);
      const monthlyContribution = Number(body.monthlyContribution ?? 0);
      const inflationRatePct = Number(body.inflationRatePct ?? 2.5);
      const goalAmount = Number(body.goalAmount ?? initialValue * 2);
      const seed = Number.isInteger(Number(body.seed)) ? Number(body.seed) : 42;
      const adjustForInflation = Boolean(body.adjustForInflation);

      if (!Number.isFinite(horizonYears) || horizonYears < 1 || horizonYears > 40) {
        res.status(400).json({ error: 'Horizon must be between 1 and 40 years.' });
        return;
      }
      if (![1000, 5000, 10000].includes(simulations)) {
        res.status(400).json({ error: 'Simulations must be 1000, 5000, or 10000.' });
        return;
      }

      const { startDate, endDate } = resolvePeriodDates('3Y');
      const tickers = portfolio.holdings.map((h) => h.ticker);
      const seriesMap = tickers.length > 0 ? await fetchMultipleHistoricalSeries(tickers, startDate, endDate) : {};
      const { barsOut } = mapSeriesToBarsPayload(seriesMap);

      const { result, executionMs } = await runPythonQuantTask<MonteCarloResponse>('monte_carlo', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        initialValue,
        horizonYears,
        simulations,
        monthlyContribution: Math.max(0, monthlyContribution),
        expectedReturnOverridePct: body.expectedReturnOverridePct ?? null,
        volatilityOverridePct: body.volatilityOverridePct ?? null,
        inflationRatePct,
        goalAmount: Math.max(0, goalAmount),
        seed,
        adjustForInflation,
      });

      result.executionMs = result.executionMs || executionMs;
      res.json(result);
    } catch (err) {
      handleRouteError(res, 'monte carlo simulation', err);
    }
  });

  // -------------------------------------------------------------
  // 8. Scenario Analysis & Historical Crisis Replay
  // -------------------------------------------------------------
  router.post('/quant/scenario', async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const portfolio = await authorizePortfolio(req, res, String(body.portfolioId || ''));
      if (!portfolio) return;

      const scenarioType = String(body.scenarioType || 'preset').toLowerCase();
      const historicalCrisisId = String(body.historicalCrisisId || 'covid_2020');

      // Use MAX history when running historical crisis replay (2008 GFC needs back to 2007-09)
      const rangeStart = scenarioType === 'historical' ? '2007-01-01' : resolvePeriodDates('1Y').startDate;
      const endDate = new Date().toISOString().split('T')[0];

      const tickers = Array.from(new Set([...portfolio.holdings.map((h) => h.ticker), 'SPY']));
      const seriesMap = portfolio.holdings.length > 0 ? await fetchMultipleHistoricalSeries(tickers, rangeStart, endDate) : {};
      const { barsOut } = mapSeriesToBarsPayload(seriesMap);

      const { result } = await runPythonQuantTask<ScenarioResponse>('scenario', {
        holdings: portfolio.holdings,
        seriesMap: barsOut,
        benchmark: 'SPY',
        scenarioType,
        presetId: body.presetId || 'broad_market_drop',
        customShocks: body.customShocks || {},
        historicalCrisisId,
      });

      res.json(result);
    } catch (err) {
      handleRouteError(res, 'scenario analysis', err);
    }
  });

  // -------------------------------------------------------------
  // 9. Advanced Equity Research (SEC EDGAR + Market Valuation)
  // -------------------------------------------------------------
  router.get('/research/fundamentals', async (req: Request, res: Response) => {
    try {
      const rawTickers = String(req.query.tickers || 'AAPL');
      const tickers = Array.from(
        new Set(
          rawTickers
            .split(',')
            .map((t) => t.trim().toUpperCase())
            .filter((t) => TICKER_REGEX.test(t))
        )
      ).slice(0, 6);

      if (tickers.length === 0) {
        res.status(400).json({ error: 'Provide at least one valid ticker symbol.' });
        return;
      }

      const fundamentals = (await Promise.all(tickers.map((t) => fetchFundamentalMetrics(t)))).filter(Boolean);
      const primary = tickers[0];
      const suggestedPeers = PEER_GROUPS[primary] || ['SPY', 'QQQ', 'AAPL'].filter((t) => t !== primary);

      res.json({
        fundamentals,
        suggestedPeers,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      handleRouteError(res, 'equity research fundamentals', err);
    }
  });

  // -------------------------------------------------------------
  // 10. AI-Powered Institutional Quantitative Intelligence Report
  // -------------------------------------------------------------
  router.post('/quant/ai-report', async (req: Request, res: Response) => {
    try {
      if (!checkRateLimit(req, 20, 60_000)) {
        res.status(429).json({ error: 'AI report rate limit reached. Please wait briefly.' });
        return;
      }

      const body = req.body || {};
      const portfolio = await authorizePortfolio(req, res, String(body.portfolioId || ''));
      if (!portfolio) return;

      if (portfolio.holdings.length === 0) {
        res.status(400).json({ error: 'Add at least one holding to generate a quantitative intelligence report.' });
        return;
      }

      const period = parsePeriod(body.period, '1Y');
      const benchmark = sanitizeTicker(body.benchmark, 'SPY') || 'SPY';
      const { startDate, endDate } = resolvePeriodDates(period);

      const tickers = Array.from(new Set([...portfolio.holdings.map((h) => h.ticker), benchmark]));
      const [seriesMap, rfInfo] = await Promise.all([
        fetchMultipleHistoricalSeries(tickers, startDate, endDate),
        fetchRiskFreeRate(),
      ]);
      const { barsOut, yieldsOut, latestFetchedAt, source, dataType } = mapSeriesToBarsPayload(seriesMap);
      const meta = {
        source,
        dataType,
        fetchedAt: latestFetchedAt,
        riskFreeRateAnnualPct: rfInfo.annualRatePct,
        riskFreeRateSource: rfInfo.source,
      };

      const [perfRes, riskRes, benchRes, divRes, optRes, mcRes, stressRes] = await Promise.all([
        runPythonQuantTask<QuantPerformanceResponse>('performance', {
          holdings: portfolio.holdings,
          transactions: portfolio.transactions || [],
          seriesMap: barsOut,
          dividendYields: yieldsOut,
          meta,
        }),
        runPythonQuantTask<QuantRiskResponse>('risk', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          benchmark,
          riskFreeRatePct: rfInfo.annualRatePct,
          confidenceLevel: 0.95,
          period,
          meta,
        }),
        runPythonQuantTask<BenchmarkComparisonResponse>('benchmark', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          benchmark,
          benchmarkName: BENCHMARK_CATALOG[benchmark]?.name || benchmark,
          riskFreeRatePct: rfInfo.annualRatePct,
          meta,
        }),
        runPythonQuantTask<DiversificationAnalysisResponse>('diversification', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          meta,
        }),
        runPythonQuantTask<PortfolioOptimizationResponse>('optimize', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          riskFreeRatePct: rfInfo.annualRatePct,
          maxWeightPct: Math.min(100, Math.max(40, Math.ceil(100 / Math.max(1, portfolio.holdings.length)) + 15)),
          meta,
        }),
        runPythonQuantTask<MonteCarloResponse>('monte_carlo', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          initialValue: Math.max(1000, portfolio.totalValue || 10000),
          horizonYears: 10,
          simulations: 1000,
          monthlyContribution: 0,
          inflationRatePct: 2.5,
          goalAmount: (portfolio.totalValue || 10000) * 2,
          seed: 42,
          adjustForInflation: false,
        }),
        runPythonQuantTask<ScenarioResponse>('scenario', {
          holdings: portfolio.holdings,
          seriesMap: barsOut,
          benchmark,
          scenarioType: 'preset',
          presetId: 'broad_market_drop',
        }),
      ]);

      const report = await generateAIQuantReport({
        portfolio,
        period,
        benchmarkTicker: benchmark,
        performance: perfRes.result,
        risk: riskRes.result,
        benchmark: benchRes.result,
        diversification: divRes.result,
        optimization: optRes.result,
        monteCarlo: mcRes.result,
        stressScenario: stressRes.result,
      });

      res.json(report);
    } catch (err) {
      handleRouteError(res, 'AI quantitative report', err);
    }
  });

  return router;
}
