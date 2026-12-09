import { FundamentalMetrics } from '../../src/types.js';
import { fetchHistoricalSeries } from './marketData.js';

const SEC_HEADERS = {
  'User-Agent': 'PortfolioIntelligenceDashboard/2.0 (research@portfolio-intelligence.local)',
  'Accept': 'application/json',
};

let CIK_MAP: Record<string, { cik: string; title: string }> | null = null;
let CIK_MAP_EXPIRES_AT = 0;

const FUNDAMENTALS_CACHE = new Map<string, { data: FundamentalMetrics; expiresAt: number }>();
const FUNDAMENTALS_TTL_MS = 60 * 60 * 1000; // 1 hour

async function getCikLookup(): Promise<Record<string, { cik: string; title: string }>> {
  const now = Date.now();
  if (CIK_MAP && CIK_MAP_EXPIRES_AT > now) {
    return CIK_MAP;
  }

  try {
    const res = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers: SEC_HEADERS,
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = (await res.json()) as Record<string, { cik_str: number; ticker: string; title: string }>;
      const map: Record<string, { cik: string; title: string }> = {};
      for (const entry of Object.values(json)) {
        if (entry?.ticker && entry?.cik_str) {
          map[entry.ticker.toUpperCase()] = {
            cik: String(entry.cik_str).padStart(10, '0'),
            title: entry.title || entry.ticker,
          };
        }
      }
      CIK_MAP = map;
      CIK_MAP_EXPIRES_AT = now + 24 * 60 * 60 * 1000;
      return map;
    }
  } catch (err) {
    console.warn('SEC company_tickers fetch warning:', err);
  }
  return CIK_MAP || {};
}

interface SecFactPoint {
  start?: string;
  end: string;
  val: number;
  form?: string;
  fp?: string;
  fy?: number;
  filed?: string;
}

function extractFactSeries(factsObj: any, tags: string[], unitCandidates: string[]): SecFactPoint[] {
  const usGaap = factsObj?.facts?.['us-gaap'] || {};
  const dei = factsObj?.facts?.dei || {};

  for (const tag of tags) {
    const node = usGaap[tag] || dei[tag];
    if (!node?.units) continue;
    for (const unit of unitCandidates) {
      const arr = node.units[unit];
      if (Array.isArray(arr) && arr.length > 0) {
        return arr;
      }
    }
    const firstUnitKey = Object.keys(node.units)[0];
    if (firstUnitKey && Array.isArray(node.units[firstUnitKey])) {
      return node.units[firstUnitKey];
    }
  }
  return [];
}

function getLatestAnnualPoints(points: SecFactPoint[], limit = 5): { fy: string; end: string; val: number }[] {
  // Filter 10-K annual reports (or full-year duration ~340-380 days if start exists, or instant balance sheet on 10-K)
  const annuals = points.filter((p) => {
    if (p.form && !['10-K', '10-K/A', '20-F'].includes(p.form)) return false;
    if (p.start && p.end) {
      const days = (new Date(p.end).getTime() - new Date(p.start).getTime()) / (86400 * 1000);
      if (days < 300) return false; // skip quarterly snippets embedded in 10-K
    }
    return typeof p.val === 'number' && !isNaN(p.val);
  });

  // Deduplicate by fiscal year or end date keeping most recently filed
  const byEnd = new Map<string, SecFactPoint>();
  for (const p of annuals) {
    const key = p.end.slice(0, 7); // YYYY-MM
    const existing = byEnd.get(key);
    if (!existing || (p.filed || '') >= (existing.filed || '')) {
      byEnd.set(key, p);
    }
  }

  return Array.from(byEnd.values())
    .sort((a, b) => a.end.localeCompare(b.end))
    .slice(-limit)
    .map((p) => ({
      fy: p.fy ? `FY${p.fy}` : p.end.slice(0, 4),
      end: p.end,
      val: p.val,
    }));
}

function getLatestInstantValue(points: SecFactPoint[]): number | null {
  const valid = points
    .filter((p) => typeof p.val === 'number' && !isNaN(p.val) && (!p.form || ['10-K', '10-Q', '10-K/A', '10-Q/A', '20-F'].includes(p.form)))
    .sort((a, b) => a.end.localeCompare(b.end) || (a.filed || '').localeCompare(b.filed || ''));
  return valid.length > 0 ? valid[valid.length - 1].val : null;
}

function getLatestTtmOrAnnual(points: SecFactPoint[]): { latest: number | null; prior: number | null; isAnnual: boolean } {
  const annuals = getLatestAnnualPoints(points, 4);
  // Also check if there is a more recent 10-Q 9M/YTD or quarterly value, or stick cleanly to audited annuals + latest 4 quarters
  const quarters = points.filter((p) => {
    if (p.form && !['10-Q', '10-Q/A'].includes(p.form)) return false;
    if (!p.start || !p.end) return false;
    const days = (new Date(p.end).getTime() - new Date(p.start).getTime()) / (86400 * 1000);
    return days >= 70 && days <= 110 && typeof p.val === 'number';
  });

  const qByEnd = new Map<string, SecFactPoint>();
  for (const q of quarters) {
    const key = q.end.slice(0, 7);
    const existing = qByEnd.get(key);
    if (!existing || (q.filed || '') >= (existing.filed || '')) {
      qByEnd.set(key, q);
    }
  }
  const sortedQ = Array.from(qByEnd.values()).sort((a, b) => a.end.localeCompare(b.end));

  if (annuals.length >= 2) {
    const latestAnnual = annuals[annuals.length - 1];
    const priorAnnual = annuals[annuals.length - 2];
    return { latest: latestAnnual.val, prior: priorAnnual.val, isAnnual: true };
  }
  if (annuals.length === 1) {
    return { latest: annuals[0].val, prior: null, isAnnual: true };
  }
  if (sortedQ.length >= 4) {
    const ttm = sortedQ.slice(-4).reduce((s, q) => s + q.val, 0);
    const prevTtm = sortedQ.length >= 8 ? sortedQ.slice(-8, -4).reduce((s, q) => s + q.val, 0) : null;
    return { latest: ttm, prior: prevTtm, isAnnual: false };
  }
  return { latest: null, prior: null, isAnnual: true };
}

function guessSectorName(ticker: string, name: string): string {
  const n = `${ticker} ${name}`.toUpperCase();
  if (['SPY', 'QQQ', 'DIA', 'IWM', 'VTI', 'VOO', 'IVV'].includes(ticker)) return 'Broad Market ETF';
  if (n.includes('ETF') || n.includes('TRUST') || n.includes('FUND')) return 'Broad Market ETF';
  if (['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'META', 'AVGO', 'AMD', 'CRM', 'PLTR', 'ORCL', 'ADBE', 'INTC'].includes(ticker)) return 'Technology';
  if (['JPM', 'BAC', 'V', 'MA', 'GS', 'MS', 'WFC', 'BRK-B', 'BLK'].includes(ticker)) return 'Financials';
  if (['LLY', 'JNJ', 'UNH', 'PFE', 'ABBV', 'MRK', 'TMO'].includes(ticker)) return 'Healthcare';
  if (['XOM', 'CVX', 'COP', 'SLB'].includes(ticker)) return 'Energy';
  if (['AMZN', 'TSLA', 'WMT', 'COST', 'HD', 'NKE', 'MCD'].includes(ticker)) return 'Consumer Cyclical';
  return 'Equities';
}

export async function fetchFundamentalMetrics(rawTicker: string): Promise<FundamentalMetrics | null> {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) return null;

  const now = Date.now();
  const cached = FUNDAMENTALS_CACHE.get(ticker);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const endDate = new Date().toISOString().split('T')[0];
  const startDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().split('T')[0];
  const marketSeries = await fetchHistoricalSeries(ticker, startDate, endDate);
  if (!marketSeries) return null;

  const price = marketSeries.regularMarketPrice;
  const prevClose = marketSeries.previousClose || price;
  const changeDayPercent = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;
  const isEtf = marketSeries.instrumentType.toUpperCase().includes('ETF');
  const assetType: 'stock' | 'etf' = isEtf ? 'etf' : 'stock';
  const sector = guessSectorName(ticker, marketSeries.name);

  const unavailableNotes: Record<string, string> = {
    forwardPE: 'Unavailable — requires Wall Street consensus forward EPS estimates (not included in free SEC/Yahoo Chart feeds).',
    pegRatio: 'Unavailable — requires 5-year consensus analyst EPS growth estimates.',
  };
  const dataSources = ['Yahoo Finance v8 Market Feed (Price, 52W Range, Dividends)'];

  let marketCap: number | null = null;
  let trailingPE: number | null = null;
  let priceToSales: number | null = null;
  let priceToBook: number | null = null;
  let evToEbitda: number | null = null;
  let revenueGrowthYoYPct: number | null = null;
  let earningsGrowthYoYPct: number | null = null;
  let roePct: number | null = null;
  let roicPct: number | null = null;
  let operatingMarginPct: number | null = null;
  let netMarginPct: number | null = null;
  let freeCashFlow: number | null = null;
  let debtToEquity: number | null = null;
  let dividendPayoutRatioPct: number | null = null;
  const historicalAnnuals: FundamentalMetrics['historicalAnnuals'] = [];

  if (isEtf) {
    unavailableNotes.secFilings = 'ETFs do not file corporate 10-K/10-Q GAAP income statements with SEC EDGAR XBRL.';
  } else {
    const cikMap = await getCikLookup();
    const cikEntry = cikMap[ticker] || cikMap[ticker.replace('.', '-')];
    if (cikEntry) {
      try {
        const res = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cikEntry.cik}.json`, {
          headers: SEC_HEADERS,
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const facts = await res.json();
          dataSources.push(`SEC EDGAR XBRL Audited Filings (CIK ${cikEntry.cik})`);

          const revPoints = extractFactSeries(facts, [
            'RevenueFromContractWithCustomerExcludingAssessedTax',
            'Revenues',
            'SalesRevenueNet',
            'RevenueFromContractWithCustomerIncludingAssessedTax',
          ], ['USD']);
          const opIncPoints = extractFactSeries(facts, ['OperatingIncomeLoss'], ['USD']);
          const netIncPoints = extractFactSeries(facts, ['NetIncomeLoss', 'ProfitLoss'], ['USD']);
          const epsPoints = extractFactSeries(facts, ['EarningsPerShareDiluted', 'EarningsPerShareBasic'], ['USD/shares']);
          const ocfPoints = extractFactSeries(facts, ['NetCashProvidedByUsedInOperatingActivities'], ['USD']);
          const capexPoints = extractFactSeries(facts, [
            'PaymentsToAcquirePropertyPlantAndEquipment',
            'PaymentsToAcquireProductiveAssets',
          ], ['USD']);
          const daPoints = extractFactSeries(facts, [
            'DepreciationDepletionAndAmortization',
            'DepreciationAndAmortization',
          ], ['USD']);
          const equityPoints = extractFactSeries(facts, [
            'StockholdersEquity',
            'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
          ], ['USD']);
          const ltDebtPoints = extractFactSeries(facts, ['LongTermDebtNoncurrent', 'LongTermDebt'], ['USD']);
          const stDebtPoints = extractFactSeries(facts, ['ShortTermBorrowings', 'DebtCurrent', 'LongTermDebtCurrent'], ['USD']);
          const cashPoints = extractFactSeries(facts, [
            'CashAndCashEquivalentsAtCarryingValue',
            'CashCashEquivalentsAndShortTermInvestments',
          ], ['USD']);
          const sharesPoints = extractFactSeries(facts, [
            'EntityCommonStockSharesOutstanding',
            'WeightedAverageNumberOfDilutedSharesOutstanding',
            'CommonStockSharesOutstanding',
          ], ['shares']);
          const divPaidPoints = extractFactSeries(facts, [
            'PaymentsOfDividends',
            'PaymentsOfDividendsCommonStock',
          ], ['USD']);

          const rev = getLatestTtmOrAnnual(revPoints);
          const opInc = getLatestTtmOrAnnual(opIncPoints);
          const netInc = getLatestTtmOrAnnual(netIncPoints);
          const eps = getLatestTtmOrAnnual(epsPoints);
          const ocf = getLatestTtmOrAnnual(ocfPoints);
          const capex = getLatestTtmOrAnnual(capexPoints);
          const da = getLatestTtmOrAnnual(daPoints);
          const divPaid = getLatestTtmOrAnnual(divPaidPoints);

          const equity = getLatestInstantValue(equityPoints);
          const ltDebt = getLatestInstantValue(ltDebtPoints) ?? 0;
          const stDebt = getLatestInstantValue(stDebtPoints) ?? 0;
          const totalDebt = ltDebt + stDebt;
          const cash = getLatestInstantValue(cashPoints) ?? 0;
          const shares = getLatestInstantValue(sharesPoints);

          if (shares && shares > 0) {
            marketCap = Math.round(price * shares);
          }

          if (eps.latest && eps.latest > 0) {
            trailingPE = Number((price / eps.latest).toFixed(2));
          } else if (marketCap && netInc.latest && netInc.latest > 0) {
            trailingPE = Number((marketCap / netInc.latest).toFixed(2));
          } else {
            unavailableNotes.trailingPE = 'Negative or unavailable trailing earnings.';
          }

          if (marketCap && rev.latest && rev.latest > 0) {
            priceToSales = Number((marketCap / rev.latest).toFixed(2));
          }
          if (marketCap && equity && equity > 0) {
            priceToBook = Number((marketCap / equity).toFixed(2));
          }

          if (rev.latest && rev.prior && rev.prior !== 0) {
            revenueGrowthYoYPct = Number((((rev.latest - rev.prior) / Math.abs(rev.prior)) * 100).toFixed(2));
          }
          if (netInc.latest && netInc.prior && netInc.prior > 0) {
            earningsGrowthYoYPct = Number((((netInc.latest - netInc.prior) / Math.abs(netInc.prior)) * 100).toFixed(2));
          }

          if (rev.latest && rev.latest > 0 && opInc.latest !== null) {
            operatingMarginPct = Number(((opInc.latest / rev.latest) * 100).toFixed(2));
          }
          if (rev.latest && rev.latest > 0 && netInc.latest !== null) {
            netMarginPct = Number(((netInc.latest / rev.latest) * 100).toFixed(2));
          }

          if (netInc.latest !== null && equity && equity > 0) {
            roePct = Number(((netInc.latest / equity) * 100).toFixed(2));
          }

          const investedCapital = (equity ?? 0) + totalDebt - cash;
          if (opInc.latest !== null && investedCapital > 0) {
            const effectiveTaxRate = 0.21;
            const nopat = opInc.latest * (1 - effectiveTaxRate);
            roicPct = Number(((nopat / investedCapital) * 100).toFixed(2));
          }

          if (ocf.latest !== null) {
            freeCashFlow = Math.round(ocf.latest - Math.abs(capex.latest ?? 0));
          }

          if (equity && equity > 0) {
            debtToEquity = Number((totalDebt / equity).toFixed(2));
          }

          if (marketCap && opInc.latest !== null) {
            const ebitda = opInc.latest + Math.abs(da.latest ?? 0);
            const ev = marketCap + totalDebt - cash;
            if (ebitda > 0) {
              evToEbitda = Number((ev / ebitda).toFixed(2));
            }
          } else {
            unavailableNotes.evToEbitda = 'Insufficient EBITDA / balance-sheet filing fields.';
          }

          if (divPaid.latest !== null && netInc.latest && netInc.latest > 0) {
            dividendPayoutRatioPct = Number(((Math.abs(divPaid.latest) / netInc.latest) * 100).toFixed(2));
          }

          // Build historical annual table (up to last 5 FYs)
          const revAnn = getLatestAnnualPoints(revPoints, 5);
          const opAnn = getLatestAnnualPoints(opIncPoints, 5);
          const netAnn = getLatestAnnualPoints(netIncPoints, 5);
          const ocfAnn = getLatestAnnualPoints(ocfPoints, 5);
          const capexAnn = getLatestAnnualPoints(capexPoints, 5);
          const epsAnn = getLatestAnnualPoints(epsPoints, 5);

          const fySet = Array.from(new Set([...revAnn.map((x) => x.fy), ...netAnn.map((x) => x.fy)]));
          for (const fy of fySet.slice(-5)) {
            const rVal = revAnn.find((x) => x.fy === fy)?.val ?? null;
            const oVal = opAnn.find((x) => x.fy === fy)?.val ?? null;
            const nVal = netAnn.find((x) => x.fy === fy)?.val ?? null;
            const ocfVal = ocfAnn.find((x) => x.fy === fy)?.val ?? null;
            const cxVal = capexAnn.find((x) => x.fy === fy)?.val ?? 0;
            const epsVal = epsAnn.find((x) => x.fy === fy)?.val ?? null;
            historicalAnnuals.push({
              fiscalYear: fy,
              revenue: rVal,
              operatingIncome: oVal,
              netIncome: nVal,
              freeCashFlow: ocfVal !== null ? ocfVal - Math.abs(cxVal) : null,
              eps: epsVal !== null ? Number(epsVal.toFixed(2)) : null,
              netMarginPct: rVal && rVal > 0 && nVal !== null ? Number(((nVal / rVal) * 100).toFixed(2)) : null,
            });
          }
        }
      } catch (err) {
        console.warn(`SEC EDGAR lookup failed for ${ticker}:`, err);
        unavailableNotes.secFilings = 'SEC EDGAR XBRL feed temporarily unreachable.';
      }
    } else {
      unavailableNotes.secFilings = 'No US SEC CIK mapping found (ADR, foreign issuer, or index ETF).';
    }
  }

  const result: FundamentalMetrics = {
    ticker,
    name: marketSeries.name,
    sector,
    assetType,
    price,
    changeDayPercent,
    marketCap,
    trailingPE,
    forwardPE: null,
    pegRatio: null,
    priceToSales,
    priceToBook,
    evToEbitda,
    revenueGrowthYoYPct,
    earningsGrowthYoYPct,
    roePct,
    roicPct,
    operatingMarginPct,
    netMarginPct,
    freeCashFlow,
    debtToEquity,
    dividendYieldPct: marketSeries.trailingDividendYieldPct,
    dividendPayoutRatioPct,
    fiftyTwoWeekHigh: marketSeries.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: marketSeries.fiftyTwoWeekLow,
    historicalAnnuals,
    dataSources,
    unavailableNotes,
  };

  FUNDAMENTALS_CACHE.set(ticker, { data: result, expiresAt: now + FUNDAMENTALS_TTL_MS });
  return result;
}
