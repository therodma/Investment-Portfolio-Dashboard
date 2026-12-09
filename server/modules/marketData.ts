import { AnalysisPeriod } from '../../src/types.js';

export interface DailyPriceBar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  adjClose: number;
  volume: number;
}

export interface DividendEvent {
  date: string; // YYYY-MM-DD
  amount: number;
}

export interface SplitEvent {
  date: string; // YYYY-MM-DD
  numerator: number;
  denominator: number;
  ratio: number;
}

export interface HistoricalSeries {
  ticker: string;
  name: string;
  currency: string;
  instrumentType: string;
  regularMarketPrice: number;
  previousClose: number;
  fiftyTwoWeekHigh: number;
  fiftyTwoWeekLow: number;
  bars: DailyPriceBar[];
  dividends: DividendEvent[];
  splits: SplitEvent[];
  trailingDividendYieldPct: number;
  fetchedAt: string;
  source: string;
  dataType: 'delayed_intraday_and_eod_historical' | 'cached_historical';
}

export interface RiskFreeRateInfo {
  annualRatePct: number;
  source: string;
  ticker: string;
  fetchedAt: string;
}

export const BENCHMARK_CATALOG: Record<string, { ticker: string; name: string; proxyNote: string }> = {
  SPY: { ticker: 'SPY', name: 'S&P 500 (SPDR SPY ETF Proxy)', proxyNote: 'Investable ETF tracking S&P 500 Index' },
  QQQ: { ticker: 'QQQ', name: 'Nasdaq-100 (Invesco QQQ ETF Proxy)', proxyNote: 'Investable ETF tracking Nasdaq-100 Index' },
  DIA: { ticker: 'DIA', name: 'Dow Jones Industrial Average (SPDR DIA Proxy)', proxyNote: 'Investable ETF tracking DJIA' },
  IWM: { ticker: 'IWM', name: 'Russell 2000 (iShares IWM ETF Proxy)', proxyNote: 'Investable ETF tracking Russell 2000 Small-Cap' },
  VTI: { ticker: 'VTI', name: 'Total US Stock Market (Vanguard VTI ETF)', proxyNote: 'Investable ETF tracking CRSP US Total Market' },
  '^GSPC': { ticker: '^GSPC', name: 'S&P 500 Price Index', proxyNote: 'Direct index level (excludes dividends)' },
};

const HISTORY_CACHE = new Map<string, { data: HistoricalSeries; expiresAt: number }>();
const HISTORY_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

let RF_CACHE: { data: RiskFreeRateInfo; expiresAt: number } | null = null;
const RF_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const YAHOO_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json,text/plain,*/*',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function fetchWithRetry(url: string, retries = 2): Promise<globalThis.Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(url, { headers: YAHOO_HEADERS, signal: controller.signal });
      clearTimeout(timeout);
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Upstream market data request failed');
}

export function resolvePeriodDates(period: AnalysisPeriod): { startDate: string; endDate: string } {
  const now = new Date();
  const endDate = now.toISOString().split('T')[0];
  const d = new Date(now);

  switch (period) {
    case '1M':
      d.setMonth(d.getMonth() - 1);
      break;
    case '3M':
      d.setMonth(d.getMonth() - 3);
      break;
    case '6M':
      d.setMonth(d.getMonth() - 6);
      break;
    case 'YTD':
      return { startDate: `${now.getUTCFullYear()}-01-01`, endDate };
    case '1Y':
      d.setFullYear(d.getFullYear() - 1);
      break;
    case '3Y':
      d.setFullYear(d.getFullYear() - 3);
      break;
    case '5Y':
      d.setFullYear(d.getFullYear() - 5);
      break;
    case 'MAX':
      return { startDate: '2007-01-01', endDate };
    default:
      d.setFullYear(d.getFullYear() - 1);
  }
  return { startDate: d.toISOString().split('T')[0], endDate };
}

export async function fetchRiskFreeRate(): Promise<RiskFreeRateInfo> {
  const now = Date.now();
  if (RF_CACHE && RF_CACHE.expiresAt > now) {
    return RF_CACHE.data;
  }

  try {
    const res = await fetchWithRetry('https://query1.finance.yahoo.com/v8/finance/chart/%5EIRX?interval=1d&range=5d');
    if (res.ok) {
      const json = await res.json();
      const rate = json?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof rate === 'number' && !isNaN(rate) && rate >= 0 && rate < 25) {
        const info: RiskFreeRateInfo = {
          annualRatePct: Number(rate.toFixed(3)),
          source: '13-Week US Treasury Bill Yield (^IRX via Yahoo Finance)',
          ticker: '^IRX',
          fetchedAt: new Date().toISOString(),
        };
        RF_CACHE = { data: info, expiresAt: now + RF_CACHE_TTL_MS };
        return info;
      }
    }
  } catch {
    // Fallback below
  }

  return {
    annualRatePct: 4.25,
    source: 'Fallback US T-Bill Reference Rate (4.25% — ^IRX feed temporarily unreachable)',
    ticker: '^IRX (fallback)',
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchHistoricalSeries(
  rawTicker: string,
  startDate: string,
  endDate: string,
  forceFresh = false
): Promise<HistoricalSeries | null> {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) return null;

  // Fetch extra 45 days before startDate so rolling windows or first-day returns align cleanly
  const requestedStartMs = new Date(`${startDate}T00:00:00Z`).getTime();
  const requestedEndMs = new Date(`${endDate}T23:59:59Z`).getTime();
  if (isNaN(requestedStartMs) || isNaN(requestedEndMs)) return null;

  // Normalize cache key by ticker + range bucket so repeated views hit cache
  const fetchStartEpoch = Math.floor((requestedStartMs - 45 * 86400 * 1000) / 1000);
  const fetchEndEpoch = Math.floor(Math.min(Date.now(), requestedEndMs + 86400 * 1000) / 1000);
  const cacheKey = `${ticker}:${startDate}:${endDate}`;

  const now = Date.now();
  const cached = HISTORY_CACHE.get(cacheKey);
  if (!forceFresh && cached && cached.expiresAt > now) {
    return { ...cached.data, dataType: 'cached_historical' };
  }

  // Also check if we have a wider cached series for this ticker that covers [startDate, endDate]
  if (!forceFresh) {
    for (const [key, entry] of HISTORY_CACHE.entries()) {
      if (key.startsWith(`${ticker}:`) && entry.expiresAt > now && entry.data.bars.length > 0) {
        const firstBar = entry.data.bars[0].date;
        const lastBar = entry.data.bars[entry.data.bars.length - 1].date;
        if (firstBar <= startDate && lastBar >= endDate) {
          const filteredBars = entry.data.bars.filter((b) => b.date >= startDate && b.date <= endDate);
          if (filteredBars.length >= 2) {
            return {
              ...entry.data,
              bars: filteredBars,
              dividends: entry.data.dividends.filter((d) => d.date >= startDate && d.date <= endDate),
              splits: entry.data.splits.filter((s) => s.date >= startDate && s.date <= endDate),
              dataType: 'cached_historical',
            };
          }
        }
      }
    }
  }

  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${fetchStartEpoch}&period2=${fetchEndEpoch}&interval=1d&events=div%7Csplit`;
      const res = await fetchWithRetry(url);
      if (!res.ok) continue;

      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result || !result.meta) continue;

      const meta = result.meta;
      const timestamps: number[] = result.timestamp || [];
      const quote = result.indicators?.quote?.[0] || {};
      const adjCloseArr: (number | null)[] = result.indicators?.adjclose?.[0]?.adjclose || [];
      const closeArr: (number | null)[] = quote.close || [];
      const openArr: (number | null)[] = quote.open || [];
      const highArr: (number | null)[] = quote.high || [];
      const lowArr: (number | null)[] = quote.low || [];
      const volArr: (number | null)[] = quote.volume || [];

      const dedupMap = new Map<string, DailyPriceBar>();
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const rawClose = closeArr[i];
        const rawAdj = adjCloseArr[i] ?? rawClose;
        if (rawClose == null || rawAdj == null || isNaN(rawClose) || isNaN(rawAdj) || rawClose <= 0 || rawAdj <= 0) {
          continue;
        }
        const dateStr = new Date(ts * 1000).toISOString().split('T')[0];
        dedupMap.set(dateStr, {
          date: dateStr,
          open: Number(((openArr[i] ?? rawClose) as number).toFixed(4)),
          high: Number(((highArr[i] ?? rawClose) as number).toFixed(4)),
          low: Number(((lowArr[i] ?? rawClose) as number).toFixed(4)),
          close: Number(rawClose.toFixed(4)),
          adjClose: Number(rawAdj.toFixed(6)),
          volume: Number(volArr[i] ?? 0),
        });
      }

      const allBars = Array.from(dedupMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      const bars = allBars.filter((b) => b.date >= startDate && b.date <= endDate);

      // Parse dividends
      const dividends: DividendEvent[] = [];
      const divObj = result.events?.dividends || {};
      for (const key of Object.keys(divObj)) {
        const ev = divObj[key];
        if (ev && typeof ev.amount === 'number' && typeof ev.date === 'number') {
          const dStr = new Date(ev.date * 1000).toISOString().split('T')[0];
          dividends.push({ date: dStr, amount: Number(ev.amount.toFixed(6)) });
        }
      }
      dividends.sort((a, b) => a.date.localeCompare(b.date));

      // Parse splits
      const splits: SplitEvent[] = [];
      const splitObj = result.events?.splits || {};
      for (const key of Object.keys(splitObj)) {
        const ev = splitObj[key];
        if (ev && typeof ev.numerator === 'number' && typeof ev.denominator === 'number' && ev.denominator > 0) {
          const dStr = new Date(ev.date * 1000).toISOString().split('T')[0];
          splits.push({
            date: dStr,
            numerator: ev.numerator,
            denominator: ev.denominator,
            ratio: Number((ev.numerator / ev.denominator).toFixed(6)),
          });
        }
      }
      splits.sort((a, b) => a.date.localeCompare(b.date));

      const currentPrice = Number((meta.regularMarketPrice ?? allBars[allBars.length - 1]?.close ?? 0).toFixed(2));
      const oneYearAgo = new Date();
      oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
      const oneYearAgoStr = oneYearAgo.toISOString().split('T')[0];
      const ttmDivTotal = dividends
        .filter((d) => d.date >= oneYearAgoStr)
        .reduce((acc, d) => acc + d.amount, 0);
      const trailingDividendYieldPct = currentPrice > 0 ? Number(((ttmDivTotal / currentPrice) * 100).toFixed(2)) : 0;

      const fullSeries: HistoricalSeries = {
        ticker,
        name: meta.shortName || meta.longName || ticker,
        currency: meta.currency || 'USD',
        instrumentType: meta.instrumentType || 'EQUITY',
        regularMarketPrice: currentPrice,
        previousClose: Number((meta.chartPreviousClose ?? meta.previousClose ?? currentPrice).toFixed(2)),
        fiftyTwoWeekHigh: Number((meta.fiftyTwoWeekHigh ?? currentPrice).toFixed(2)),
        fiftyTwoWeekLow: Number((meta.fiftyTwoWeekLow ?? currentPrice).toFixed(2)),
        bars: bars.length > 0 ? bars : allBars,
        dividends,
        splits,
        trailingDividendYieldPct,
        fetchedAt: new Date().toISOString(),
        source: 'Yahoo Finance v8 Historical Market Feed (Adjusted Close + Corporate Actions)',
        dataType: 'delayed_intraday_and_eod_historical',
      };

      // Cache full allBars slice too if we had extra bars
      HISTORY_CACHE.set(cacheKey, {
        data: fullSeries,
        expiresAt: now + HISTORY_CACHE_TTL_MS,
      });

      return fullSeries;
    } catch {
      // Try next host
    }
  }

  // Fallback: Stooq daily historical CSV when Yahoo Finance is unreachable or rate-limited
  try {
    const stooqSym = ticker.startsWith('^') ? ticker.toLowerCase() : `${ticker.toLowerCase().replace('.', '-')}.us`;
    const d1 = startDate.replace(/-/g, '');
    const d2 = endDate.replace(/-/g, '');
    const stooqUrl = `https://stooq.com/q/d/l/?s=${encodeURIComponent(stooqSym)}&d1=${d1}&d2=${d2}&i=d`;
    const res = await fetchWithRetry(stooqUrl, 1);
    if (res.ok) {
      const csv = await res.text();
      const lines = csv.trim().split('\n');
      if (lines.length >= 3 && lines[0].toLowerCase().includes('date')) {
        const bars: DailyPriceBar[] = [];
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split(',');
          const dStr = cols[0]?.trim();
          const o = Number(cols[1]);
          const h = Number(cols[2]);
          const l = Number(cols[3]);
          const c = Number(cols[4]);
          const v = Number(cols[5] || 0);
          if (/^\d{4}-\d{2}-\d{2}$/.test(dStr) && Number.isFinite(c) && c > 0) {
            bars.push({
              date: dStr,
              open: Number.isFinite(o) ? o : c,
              high: Number.isFinite(h) ? h : c,
              low: Number.isFinite(l) ? l : c,
              close: c,
              adjClose: c,
              volume: Number.isFinite(v) ? v : 0,
            });
          }
        }
        bars.sort((a, b) => a.date.localeCompare(b.date));
        if (bars.length >= 2) {
          const latestBar = bars[bars.length - 1];
          const prevBar = bars[bars.length - 2];
          const stooqSeries: HistoricalSeries = {
            ticker,
            name: ticker,
            currency: 'USD',
            instrumentType: ['SPY', 'QQQ', 'DIA', 'IWM', 'VTI', 'VOO', 'IVV'].includes(ticker) ? 'ETF' : 'EQUITY',
            regularMarketPrice: latestBar.close,
            previousClose: prevBar.close,
            fiftyTwoWeekHigh: Math.max(...bars.slice(-252).map((b) => b.high)),
            fiftyTwoWeekLow: Math.min(...bars.slice(-252).map((b) => b.low)),
            bars,
            dividends: [],
            splits: [],
            trailingDividendYieldPct: 0,
            fetchedAt: new Date().toISOString(),
            source: 'Stooq Daily Historical Market Feed (Fallback)',
            dataType: 'cached_historical',
          };
          HISTORY_CACHE.set(cacheKey, {
            data: stooqSeries,
            expiresAt: now + HISTORY_CACHE_TTL_MS,
          });
          return stooqSeries;
        }
      }
    }
  } catch {
    // No fallback available
  }

  return null;
}

export async function fetchMultipleHistoricalSeries(
  tickers: string[],
  startDate: string,
  endDate: string,
  forceFresh = false
): Promise<Record<string, HistoricalSeries>> {
  const uniqueTickers = Array.from(new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean)));
  const results = await Promise.all(
    uniqueTickers.map(async (ticker) => {
      const series = await fetchHistoricalSeries(ticker, startDate, endDate, forceFresh);
      return { ticker, series };
    })
  );

  const map: Record<string, HistoricalSeries> = {};
  for (const item of results) {
    if (item.series && item.series.bars.length > 0) {
      map[item.ticker] = item.series;
    }
  }
  return map;
}
