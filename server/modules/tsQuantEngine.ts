/**
 * Native TypeScript Quantitative Engine
 * Exact in-process parity implementation of /quant_engine/*.py so all quantitative analytics
 * work reliably in Node.js-only runtime containers where python3 is unavailable (ENOENT).
 */

export type QuantTask =
  | 'performance'
  | 'risk'
  | 'benchmark'
  | 'diversification'
  | 'optimize'
  | 'backtest'
  | 'monte_carlo'
  | 'scenario';

const TRADING_DAYS_PER_YEAR = 252;

function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1.0 / (1.0 + p * ax);
  const y = 1.0 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-ax * ax);
  return sign * y;
}

export function normCdf(x: number): number {
  return 0.5 * (1.0 + erfApprox(x / Math.SQRT2));
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2.0 * Math.PI);
}

export function normPpf(p: number): number {
  if (p <= 0.0) return -10.0;
  if (p >= 1.0) return 10.0;
  if (p === 0.5) return 0.0;

  const a = [
    -3.969683028665376e1,
    2.209460984245205e2,
    -2.759285104469687e2,
    1.38357751867269e2,
    -3.066479806614716e1,
    2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1,
    1.615858368580409e2,
    -1.556989798598866e2,
    6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3,
    -3.223964580411365e-1,
    -2.400758277161838e0,
    -2.549732539343734e0,
    4.374664141464968e0,
    2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3,
    3.224671290700398e-1,
    2.445134137142996e0,
    3.754408661907416e0,
  ];

  const pLow = 0.02425;
  const pHigh = 1.0 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2.0 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0)
    );
  }
  const q = Math.sqrt(-2.0 * Math.log(1.0 - p));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
  );
}

function mean(vals: number[]): number {
  if (vals.length === 0) return 0.0;
  let s = 0;
  for (let i = 0; i < vals.length; i++) s += vals[i];
  return s / vals.length;
}

function sampleVariance(vals: number[]): number {
  const n = vals.length;
  if (n < 2) return 0.0;
  const m = mean(vals);
  let s = 0;
  for (let i = 0; i < n; i++) {
    const d = vals[i] - m;
    s += d * d;
  }
  return s / (n - 1);
}

function sampleStd(vals: number[]): number {
  return Math.sqrt(Math.max(0.0, sampleVariance(vals)));
}

function covariance(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 2) return 0.0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += y[i];
  }
  const mx = sx / n;
  const my = sy / n;
  let s = 0;
  for (let i = 0; i < n; i++) {
    s += (x[i] - mx) * (y[i] - my);
  }
  return s / (n - 1);
}

function correlation(x: number[], y: number[]): number {
  const sx = sampleStd(x);
  const sy = sampleStd(y);
  if (sx <= 1e-12 || sy <= 1e-12) return 0.0;
  const cov = covariance(x, y);
  return Math.max(-1.0, Math.min(1.0, cov / (sx * sy)));
}

function quantile(sortedVals: number[], q: number): number {
  const n = sortedVals.length;
  if (n === 0) return 0.0;
  if (n === 1) return sortedVals[0];
  const pos = Math.max(0.0, Math.min(n - 1, q * (n - 1)));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedVals[lo];
  const frac = pos - lo;
  return sortedVals[lo] * (1.0 - frac) + sortedVals[hi] * frac;
}

interface PriceBar {
  date?: string;
  close?: number;
  adjClose?: number;
}

function alignPriceSeries(
  seriesMap: Record<string, PriceBar[]>,
  tickers: string[],
  useAdjClose = true
): { dates: string[]; aligned: Record<string, number[]>; missingFilled: number } {
  const cleanMaps: Record<string, Map<string, number>> = {};
  const firstDates: string[] = [];
  const lastDates: string[] = [];
  const allDatesSet = new Set<string>();

  for (const t of tickers) {
    const bars = seriesMap[t] || [];
    const dmap = new Map<string, number>();
    for (const b of bars) {
      const d = b?.date;
      const p = useAdjClose && b?.adjClose ? b.adjClose : b?.close;
      if (d && typeof p === 'number' && Number.isFinite(p) && p > 0) {
        dmap.set(d, p);
      }
    }
    if (dmap.size > 0) {
      cleanMaps[t] = dmap;
      const sDates = Array.from(dmap.keys()).sort();
      firstDates.push(sDates[0]);
      lastDates.push(sDates[sDates.length - 1]);
      for (const sd of sDates) allDatesSet.add(sd);
    }
  }

  const activeTickers = tickers.filter((t) => Boolean(cleanMaps[t]));
  if (Object.keys(cleanMaps).length === 0 || activeTickers.length === 0) {
    return { dates: [], aligned: {}, missingFilled: 0 };
  }

  let commonStart = firstDates[0];
  for (const d of firstDates) if (d > commonStart) commonStart = d;
  let commonEnd = lastDates[0];
  for (const d of lastDates) if (d < commonEnd) commonEnd = d;

  const candidateDates = Array.from(allDatesSet)
    .filter((d) => d >= commonStart && d <= commonEnd)
    .sort();

  if (candidateDates.length < 2) {
    return { dates: [], aligned: {}, missingFilled: 0 };
  }

  const aligned: Record<string, number[]> = {};
  const lastKnown: Record<string, number | undefined> = {};
  for (const t of activeTickers) aligned[t] = [];

  let missingFilled = 0;
  const finalDates: string[] = [];

  for (const d of candidateDates) {
    let rowOk = true;
    const rowVals: Record<string, number> = {};
    let rowMissing = 0;
    for (const t of activeTickers) {
      const val = cleanMaps[t].get(d);
      if (val !== undefined) {
        lastKnown[t] = val;
        rowVals[t] = val;
      } else if (lastKnown[t] !== undefined) {
        rowVals[t] = lastKnown[t]!;
        rowMissing += 1;
      } else {
        rowOk = false;
        break;
      }
    }
    if (rowOk) {
      finalDates.push(d);
      missingFilled += rowMissing;
      for (const t of activeTickers) {
        aligned[t].push(rowVals[t]);
      }
    }
  }

  return { dates: finalDates, aligned, missingFilled };
}

function computeSimpleReturns(prices: number[]): number[] {
  if (prices.length < 2) return [];
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    const prev = prices[i - 1];
    const curr = prices[i];
    rets.push(prev > 0 ? curr / prev - 1.0 : 0.0);
  }
  return rets;
}

function computeCovarianceMatrix(returnVectors: number[][], annualize = true): number[][] {
  const n = returnVectors.length;
  if (n === 0) return [];
  const scale = annualize ? TRADING_DAYS_PER_YEAR : 1.0;
  const mat: number[][] = Array.from({ length: n }, () => new Array(n).fill(0.0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const c = covariance(returnVectors[i], returnVectors[j]) * scale;
      mat[i][j] = c;
      mat[j][i] = c;
    }
  }
  return mat;
}

function computeCorrelationMatrix(returnVectors: number[][]): number[][] {
  const n = returnVectors.length;
  if (n === 0) return [];
  const mat: number[][] = Array.from({ length: n }, () => new Array(n).fill(0.0));
  for (let i = 0; i < n; i++) {
    mat[i][i] = 1.0;
    for (let j = i + 1; j < n; j++) {
      const r = correlation(returnVectors[i], returnVectors[j]);
      mat[i][j] = r;
      mat[j][i] = r;
    }
  }
  return mat;
}

function matVec(mat: number[][], vec: number[]): number[] {
  return mat.map((row) => {
    let s = 0;
    for (let j = 0; j < vec.length; j++) s += row[j] * vec[j];
    return s;
  });
}

function quadForm(vec: number[], mat: number[][]): number {
  const mv = matVec(mat, vec);
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * mv[i];
  return s;
}

function choleskyDecomposition(matrix: number[][]): number[][] {
  const n = matrix.length;
  if (n === 0) return [];

  let jitter = 0.0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0.0));
    let ok = true;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let s = 0;
        for (let k = 0; k < j; k++) s += L[i][k] * L[j][k];
        if (i === j) {
          const val = matrix[i][i] + jitter - s;
          if (val <= 1e-14) {
            ok = false;
            break;
          }
          L[i][j] = Math.sqrt(val);
        } else {
          if (Math.abs(L[j][j]) < 1e-14) {
            ok = false;
            break;
          }
          L[i][j] = (matrix[i][j] - s) / L[j][j];
        }
      }
      if (!ok) break;
    }
    if (ok) return L;
    jitter = jitter === 0.0 ? 1e-10 : jitter * 10.0;
  }

  return Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (__, j) => (i === j ? Math.sqrt(Math.max(1e-10, matrix[i][i])) : 0.0))
  );
}

// -------------------------------------------------------------
// Portfolio Analytics (XIRR, HHI, Performance)
// -------------------------------------------------------------
function calculateXirr(cashFlows: [string, number][]): number | null {
  if (cashFlows.length < 2) return null;
  const hasPos = cashFlows.some(([, cf]) => cf > 0);
  const hasNeg = cashFlows.some(([, cf]) => cf < 0);
  if (!hasPos || !hasNeg) return null;

  const parsed = cashFlows
    .map(([d, v]) => ({ time: Date.parse(d.slice(0, 10) + 'T00:00:00Z'), val: Number(v) }))
    .filter((x) => Number.isFinite(x.time) && Number.isFinite(x.val))
    .sort((a, b) => a.time - b.time);

  if (parsed.length < 2) return null;
  const t0 = parsed[0].time;
  const days = parsed.map((p) => (p.time - t0) / (86400 * 1000 * 365.0));
  if (Math.max(...days) <= 1.0 / 365.0) return null;
  const amounts = parsed.map((p) => p.val);

  const npv = (rate: number): number => {
    if (rate <= -0.9999) return Infinity;
    let s = 0;
    for (let i = 0; i < amounts.length; i++) s += amounts[i] / Math.pow(1.0 + rate, days[i]);
    return s;
  };
  const dNpv = (rate: number): number => {
    if (rate <= -0.9999) return Infinity;
    let s = 0;
    for (let i = 0; i < amounts.length; i++) s += (-days[i] * amounts[i]) / Math.pow(1.0 + rate, days[i] + 1.0);
    return s;
  };

  for (const guess of [0.1, 0.0, -0.1, 0.25]) {
    let r = guess;
    for (let iter = 0; iter < 80; iter++) {
      const f = npv(r);
      if (Math.abs(f) < 1e-6) {
        if (r > -0.99 && r < 10.0) return r;
        break;
      }
      const df = dNpv(r);
      if (Math.abs(df) < 1e-12) break;
      let rNext = r - f / df;
      if (rNext <= -0.999) rNext = -0.95;
      else if (rNext > 10.0) rNext = 5.0;
      if (Math.abs(rNext - r) < 1e-7) {
        if (rNext > -0.99 && rNext < 10.0) return rNext;
        break;
      }
      r = rNext;
    }
  }

  let lo = -0.95;
  let hi = 5.0;
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = 0.5 * (lo + hi);
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-6) return mid;
    if (fLo * fMid <= 0) {
      hi = mid;
    } else {
      lo = mid;
      fLo = fMid;
    }
  }
  return 0.5 * (lo + hi);
}

function computeHhi(weights: number[]): { hhi: number; hhiNorm: number; effN: number } {
  const clean = weights.map((w) => Math.max(0.0, Number(w))).filter((w) => w > 0);
  const total = clean.reduce((a, b) => a + b, 0);
  if (total <= 0 || clean.length === 0) return { hhi: 0, hhiNorm: 0, effN: 0 };
  const normW = clean.map((w) => w / total);
  const sumSq = normW.reduce((a, w) => a + w * w, 0);
  const hhi = sumSq * 10000.0;
  const n = normW.length;
  const hhiNorm = n > 1 ? (sumSq - 1.0 / n) / (1.0 - 1.0 / n) : 1.0;
  const effN = sumSq > 0 ? 1.0 / sumSq : 0.0;
  return {
    hhi: roundTo(hhi, 2),
    hhiNorm: roundTo(Math.max(0.0, hhiNorm), 4),
    effN: roundTo(effN, 2),
  };
}

function buildPortfolioReturnSeries(holdings: any[], seriesMap: Record<string, PriceBar[]>) {
  if (!holdings || holdings.length === 0) {
    return { dates: [] as string[], portReturns: [] as number[], assetReturns: {} as Record<string, number[]>, weights: {} as Record<string, number>, missingFilled: 0 };
  }

  let totalVal = 0;
  const rawWeights: Record<string, number> = {};
  for (const h of holdings) {
    const t = String(h.ticker || '').toUpperCase();
    const val = Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0);
    totalVal += val;
    if (t && val > 0) rawWeights[t] = (rawWeights[t] || 0) + val;
  }
  if (totalVal <= 0) {
    return { dates: [], portReturns: [], assetReturns: {}, weights: {}, missingFilled: 0 };
  }

  const tickers = Object.keys(rawWeights).filter((t) => seriesMap[t] && seriesMap[t].length >= 2);
  if (tickers.length === 0) {
    return { dates: [], portReturns: [], assetReturns: {}, weights: {}, missingFilled: 0 };
  }

  const { dates, aligned, missingFilled } = alignPriceSeries(seriesMap, tickers, true);
  if (dates.length < 2) {
    return { dates: [], portReturns: [], assetReturns: {}, weights: {}, missingFilled };
  }

  const activeTickers = Object.keys(aligned);
  const wSum = activeTickers.reduce((acc, t) => acc + rawWeights[t], 0);
  const weights: Record<string, number> = {};
  const assetReturns: Record<string, number[]> = {};
  for (const t of activeTickers) {
    weights[t] = rawWeights[t] / wSum;
    assetReturns[t] = computeSimpleReturns(aligned[t]);
  }

  const nRets = dates.length - 1;
  const portReturns: number[] = [];
  for (let i = 0; i < nRets; i++) {
    let rp = 0;
    for (const t of activeTickers) rp += weights[t] * assetReturns[t][i];
    portReturns.push(rp);
  }

  return { dates, portReturns, assetReturns, weights, missingFilled };
}

function analyzePortfolioPerformance(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const transactions: any[] = payload.transactions || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const dividendYields: Record<string, number> = payload.dividendYields || payload.dividendYieldMap || {};
  const metaIn = payload.meta || {};

  if (holdings.length === 0) {
    return {
      summary: {
        totalValue: 0.0,
        totalCost: 0.0,
        unrealizedGainLoss: 0.0,
        unrealizedGainLossPct: 0.0,
        dailyReturnPct: null,
        monthlyReturnPct: null,
        cumulativeReturnPct: null,
        annualizedReturnPct: null,
        cagrPct: null,
        timeWeightedReturnPct: null,
        moneyWeightedReturnPct: null,
        mwrStatus: 'No holdings or cash flows available.',
        estimatedAnnualDividendIncome: 0.0,
        portfolioDividendYieldPct: 0.0,
        hhi: 0.0,
        hhiNormalized: 0.0,
        effectiveHoldings: 0.0,
        topHoldingWeightPct: 0.0,
        top3ConcentrationPct: 0.0,
        concentrationLabel: 'Low',
      },
      assets: [],
      sectorAllocation: [],
      returnSeries: [],
      monthlyReturns: [],
      methodology: {
        summary: 'Add holdings to compute quantitative return attribution, TWR, MWR, and concentration metrics.',
        assumptions: [],
        limitations: [],
      },
      meta: metaIn,
    };
  }

  let totalValue = 0;
  let totalCost = 0;
  const holdingItems: any[] = [];
  for (const h of holdings) {
    const shares = Number(h.shares || 0);
    const costP = Number(h.purchasePrice || 0);
    const currP = Number(h.currentPrice ?? costP);
    const val = shares * currP;
    const cost = shares * costP;
    totalValue += val;
    totalCost += cost;
    holdingItems.push({
      ticker: String(h.ticker || '').toUpperCase(),
      companyName: h.companyName || h.ticker || '',
      sector: h.sector || 'Other',
      shares,
      costPrice: costP,
      currentPrice: currP,
      marketValue: val,
      costBasis: cost,
    });
  }

  const unrealizedGl = totalValue - totalCost;
  const unrealizedPct = totalCost > 0 ? (unrealizedGl / totalCost) * 100.0 : 0.0;

  const { dates, portReturns, assetReturns, missingFilled } = buildPortfolioReturnSeries(holdings, seriesMap);

  const cumulativeIndex = [100.0];
  for (const r of portReturns) cumulativeIndex.push(cumulativeIndex[cumulativeIndex.length - 1] * (1.0 + r));

  const cumulativeReturnPct = portReturns.length > 0 ? (cumulativeIndex[cumulativeIndex.length - 1] / 100.0 - 1.0) * 100.0 : null;
  const twrPct = cumulativeReturnPct;
  const dailyReturnPct = portReturns.length > 0 ? portReturns[portReturns.length - 1] * 100.0 : null;

  let monthlyReturnPct: number | null = null;
  if (portReturns.length >= 21) {
    let mIdx = 1.0;
    for (const r of portReturns.slice(-21)) mIdx *= 1.0 + r;
    monthlyReturnPct = (mIdx - 1.0) * 100.0;
  } else if (portReturns.length > 0) {
    monthlyReturnPct = cumulativeReturnPct;
  }

  let annualizedReturnPct: number | null = null;
  let cagrPct: number | null = null;
  if (portReturns.length >= 2 && cumulativeIndex[cumulativeIndex.length - 1] > 0) {
    const years = portReturns.length / TRADING_DAYS_PER_YEAR;
    if (years > 0) {
      const cagr = Math.pow(cumulativeIndex[cumulativeIndex.length - 1] / 100.0, 1.0 / years) - 1.0;
      annualizedReturnPct = cagr * 100.0;
      cagrPct = cagr * 100.0;
    }
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  let mwrPct: number | null = null;
  let mwrStatus = 'Requires dated purchase/deposit transactions prior to today.';
  const cfList: [string, number][] = [];
  for (const tx of transactions) {
    const txType = String(tx.type || '').toUpperCase();
    const txDate = String(tx.date || '').slice(0, 10);
    const amt = Math.abs(Number(tx.amount || 0));
    if (!txDate || amt <= 0) continue;
    if (txType === 'BUY' || txType === 'DEPOSIT') cfList.push([txDate, -amt]);
    else if (txType === 'SELL' || txType === 'WITHDRAWAL' || txType === 'DIVIDEND') cfList.push([txDate, amt]);
  }

  if (cfList.length > 0 && totalValue > 0) {
    const earliestDate = cfList.reduce((minD, [d]) => (d < minD ? d : minD), cfList[0][0]);
    if (earliestDate < todayStr) {
      cfList.push([todayStr, totalValue]);
      const xirr = calculateXirr(cfList);
      if (xirr !== null) {
        mwrPct = roundTo(xirr * 100.0, 2);
        mwrStatus = `Computed via XIRR over ${cfList.length - 1} dated cash flows.`;
      } else {
        mwrStatus = 'Cash flows did not converge to a unique IRR root.';
      }
    } else {
      mwrStatus = 'All recorded transactions occurred today; MWR requires >= 2 distinct dates.';
    }
  }

  let totalDivIncome = 0;
  const assetsOut: any[] = [];
  const sectorTotals: Record<string, number> = {};
  for (const item of holdingItems) {
    const t = item.ticker;
    const wPct = totalValue > 0 ? (item.marketValue / totalValue) * 100.0 : 0.0;
    const divY = Number(dividendYields[t] || 0.0);
    const estDiv = item.marketValue * (divY / 100.0);
    totalDivIncome += estDiv;
    sectorTotals[item.sector] = (sectorTotals[item.sector] || 0) + item.marketValue;

    const retsT = assetReturns[t] || [];
    let pRet: number | null = null;
    let annRet: number | null = null;
    let annVol: number | null = null;
    let contrib: number | null = null;
    if (retsT.length > 0) {
      let prod = 1.0;
      for (const r of retsT) prod *= 1.0 + r;
      pRet = (prod - 1.0) * 100.0;
      const yrsT = retsT.length / TRADING_DAYS_PER_YEAR;
      annRet = yrsT > 0 && prod > 0 ? (Math.pow(prod, 1.0 / yrsT) - 1.0) * 100.0 : null;
      annVol = sampleStd(retsT) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
      contrib = (wPct / 100.0) * pRet;
    }

    const unrealT = item.marketValue - item.costBasis;
    const unrealTPct = item.costBasis > 0 ? (unrealT / item.costBasis) * 100.0 : 0.0;

    assetsOut.push({
      ticker: t,
      companyName: item.companyName,
      sector: item.sector,
      weightPct: roundTo(wPct, 2),
      marketValue: roundTo(item.marketValue, 2),
      costBasis: roundTo(item.costBasis, 2),
      unrealizedGainLoss: roundTo(unrealT, 2),
      unrealizedReturnPct: roundTo(unrealTPct, 2),
      periodReturnPct: pRet !== null ? roundTo(pRet, 2) : null,
      annualizedReturnPct: annRet !== null ? roundTo(annRet, 2) : null,
      annualizedVolatilityPct: annVol !== null ? roundTo(annVol, 2) : null,
      dividendYieldPct: roundTo(divY, 2),
      estimatedAnnualDividendIncome: roundTo(estDiv, 2),
      contributionToReturnPct: contrib !== null ? roundTo(contrib, 2) : null,
    });
  }

  assetsOut.sort((a, b) => b.weightPct - a.weightPct);
  const portDivYieldPct = totalValue > 0 ? (totalDivIncome / totalValue) * 100.0 : 0.0;

  const weightsPctList = assetsOut.map((a) => a.weightPct);
  const { hhi, hhiNorm, effN } = computeHhi(weightsPctList);
  const topWeight = weightsPctList[0] || 0.0;
  const top3Weight = weightsPctList.slice(0, 3).reduce((a, b) => a + b, 0);
  const concLabel = hhi >= 2500 || topWeight >= 35 ? 'High' : hhi >= 1500 ? 'Moderate' : 'Low';

  const sectorAlloc = Object.entries(sectorTotals)
    .sort((a, b) => b[1] - a[1])
    .map(([sec, val]) => ({
      sector: sec,
      value: roundTo(val, 2),
      weightPct: roundTo(totalValue > 0 ? (val / totalValue) * 100.0 : 0.0, 2),
    }));

  const returnSeries: any[] = [];
  if (dates.length > 0 && cumulativeIndex.length === dates.length) {
    const step = Math.max(1, Math.floor(dates.length / 300));
    for (let idx = 0; idx < dates.length; idx += step) {
      const dr = idx > 0 ? portReturns[idx - 1] * 100.0 : 0.0;
      returnSeries.push({
        date: dates[idx],
        portfolioIndex: roundTo(cumulativeIndex[idx], 4),
        dailyReturnPct: roundTo(dr, 4),
        cumulativeReturnPct: roundTo(cumulativeIndex[idx] - 100.0, 2),
      });
    }
    if ((dates.length - 1) % step !== 0) {
      const lastI = dates.length - 1;
      returnSeries.push({
        date: dates[lastI],
        portfolioIndex: roundTo(cumulativeIndex[lastI], 4),
        dailyReturnPct: roundTo(portReturns[portReturns.length - 1] * 100.0, 4),
        cumulativeReturnPct: roundTo(cumulativeIndex[lastI] - 100.0, 2),
      });
    }
  }

  const monthlyBuckets = new Map<string, { yr: number; mo: number; factor: number }>();
  for (let idx = 0; idx < portReturns.length; idx++) {
    const dStr = dates[idx + 1];
    const yr = Number(dStr.slice(0, 4));
    const mo = Number(dStr.slice(5, 7));
    const key = `${yr}-${String(mo).padStart(2, '0')}`;
    const existing = monthlyBuckets.get(key) || { yr, mo, factor: 1.0 };
    existing.factor *= 1.0 + portReturns[idx];
    monthlyBuckets.set(key, existing);
  }

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthlyReturns = Array.from(monthlyBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([, v]) => ({
      year: v.yr,
      month: v.mo,
      label: `${monthNames[v.mo - 1]} ${v.yr}`,
      returnPct: roundTo((v.factor - 1.0) * 100.0, 2),
    }))
    .slice(-24);

  const metaOut = {
    ...metaIn,
    tradingDaysAligned: dates.length,
    startDate: dates[0] ?? null,
    endDate: dates[dates.length - 1] ?? null,
    missingObservationsHandled: missingFilled,
  };

  return {
    summary: {
      totalValue: roundTo(totalValue, 2),
      totalCost: roundTo(totalCost, 2),
      unrealizedGainLoss: roundTo(unrealizedGl, 2),
      unrealizedGainLossPct: roundTo(unrealizedPct, 2),
      dailyReturnPct: dailyReturnPct !== null ? roundTo(dailyReturnPct, 3) : null,
      monthlyReturnPct: monthlyReturnPct !== null ? roundTo(monthlyReturnPct, 2) : null,
      cumulativeReturnPct: cumulativeReturnPct !== null ? roundTo(cumulativeReturnPct, 2) : null,
      annualizedReturnPct: annualizedReturnPct !== null ? roundTo(annualizedReturnPct, 2) : null,
      cagrPct: cagrPct !== null ? roundTo(cagrPct, 2) : null,
      timeWeightedReturnPct: twrPct !== null ? roundTo(twrPct, 2) : null,
      moneyWeightedReturnPct: mwrPct,
      mwrStatus,
      estimatedAnnualDividendIncome: roundTo(totalDivIncome, 2),
      portfolioDividendYieldPct: roundTo(portDivYieldPct, 2),
      hhi,
      hhiNormalized: hhiNorm,
      effectiveHoldings: effN,
      topHoldingWeightPct: roundTo(topWeight, 2),
      top3ConcentrationPct: roundTo(top3Weight, 2),
      concentrationLabel: concLabel,
    },
    assets: assetsOut,
    sectorAllocation: sectorAlloc,
    returnSeries,
    monthlyReturns,
    methodology: {
      summary:
        'Historical portfolio returns use dividend- and split-adjusted daily close prices aligned on common trading days using current market-value weights. Time-Weighted Return (TWR) compounds daily sub-period returns free of cash-flow timing bias; Money-Weighted Return (MWR) solves for Internal Rate of Return (XIRR) across dated cash flows.',
      assumptions: [
        'Adjusted close prices implicitly assume dividend reinvestment and corporate split normalization.',
        'Historical return reconstruction holds current position weights constant across the lookback window unless evaluated in the Backtester.',
        '252 trading days per year is used for annualized scaling.',
      ],
      limitations: [
        'MWR (XIRR) requires dated buy/deposit/withdrawal transactions across >= 2 distinct calendar dates.',
        "If a holding IPO'd more recently than the selected lookback start, the aligned window begins at the latest listing date.",
      ],
    },
    meta: metaOut,
  };
}

// -------------------------------------------------------------
// Risk Analytics & Drawdown Engine
// -------------------------------------------------------------
function computeDrawdownStats(dates: string[], returns: number[]) {
  if (returns.length === 0 || dates.length < 2) {
    return {
      series: [] as { date: string; drawdownPct: number }[],
      maxDd: null as number | null,
      peakDate: null as string | null,
      troughDate: null as string | null,
      recoveryDate: null as string | null,
      currentDdPct: null as number | null,
    };
  }

  let equity = 1.0;
  let peak = 1.0;
  let peakDate = dates[0];
  let maxDd = 0.0;
  let mddPeakDate: string | null = dates[0];
  let mddTroughDate: string | null = dates[0];
  let mddTroughIdx = 0;

  const series: { date: string; drawdownPct: number }[] = [{ date: dates[0], drawdownPct: 0.0 }];
  const equities: number[] = [1.0];

  for (let idx = 0; idx < returns.length; idx++) {
    equity *= 1.0 + returns[idx];
    const d = dates[idx + 1];
    equities.push(equity);
    if (equity > peak) {
      peak = equity;
      peakDate = d;
    }
    const dd = equity / peak - 1.0;
    series.push({ date: d, drawdownPct: roundTo(dd * 100.0, 2) });
    if (dd < maxDd) {
      maxDd = dd;
      mddPeakDate = peakDate;
      mddTroughDate = d;
      mddTroughIdx = idx + 1;
    }
  }

  let recoveryDate: string | null = null;
  if (maxDd < 0.0) {
    const peakIdx = mddPeakDate ? dates.indexOf(mddPeakDate) : 0;
    const targetPeak = equities[peakIdx >= 0 ? peakIdx : 0];
    for (let j = mddTroughIdx + 1; j < equities.length; j++) {
      if (equities[j] >= targetPeak - 1e-12) {
        recoveryDate = dates[j];
        break;
      }
    }
  }

  const currentDdPct = series.length > 0 ? roundTo(series[series.length - 1].drawdownPct, 2) : null;
  return {
    series,
    maxDd: roundTo(maxDd * 100.0, 2),
    peakDate: mddPeakDate,
    troughDate: mddTroughDate,
    recoveryDate,
    currentDdPct,
  };
}

function computeRiskMetricsFromReturns(
  portReturns: number[],
  benchReturns: number[] | null,
  dates: string[],
  portfolioValue: number,
  rfAnnualPct = 4.25,
  confidenceLevel = 0.95
) {
  if (portReturns.length < 2) {
    return {
      metrics: {
        annualizedVolatilityPct: null,
        dailyStdDevPct: null,
        monthlyStdDevPct: null,
        downsideDeviationPct: null,
        sharpeRatio: null,
        sortinoRatio: null,
        treynorRatio: null,
        maxDrawdownPct: null,
        maxDrawdownPeakDate: null,
        maxDrawdownTroughDate: null,
        maxDrawdownRecoveryDate: null,
        currentDrawdownPct: null,
        beta: null,
        jensensAlphaPct: null,
        historicalVarPct: null,
        parametricVarPct: null,
        historicalCvarPct: null,
        parametricCvarPct: null,
        historicalVarDollars: null,
        parametricVarDollars: null,
        historicalCvarDollars: null,
        trackingErrorPct: null,
        informationRatio: null,
      },
      drawdownSeries: [],
      returnDistribution: [],
    };
  }

  const rfDec = rfAnnualPct / 100.0;
  const rfDaily = rfDec / TRADING_DAYS_PER_YEAR;
  const dailyMean = mean(portReturns);
  const dailyStd = sampleStd(portReturns);
  const annReturn = dailyMean * TRADING_DAYS_PER_YEAR;
  const annVol = dailyStd * Math.sqrt(TRADING_DAYS_PER_YEAR);
  const monthlyStd = dailyStd * Math.sqrt(21.0);

  let downsideSum = 0;
  for (const r of portReturns) {
    const d = Math.min(0.0, r - rfDaily);
    downsideSum += d * d;
  }
  const downsideDevDaily = Math.sqrt(downsideSum / portReturns.length);
  const downsideDevAnn = downsideDevDaily * Math.sqrt(TRADING_DAYS_PER_YEAR);

  const sharpe = annVol > 1e-9 ? (annReturn - rfDec) / annVol : null;
  const sortino = downsideDevAnn > 1e-9 ? (annReturn - rfDec) / downsideDevAnn : null;

  const alpha = Math.max(0.001, Math.min(0.25, 1.0 - confidenceLevel));
  const sortedRets = [...portReturns].sort((a, b) => a - b);
  const histVarRet = quantile(sortedRets, alpha);
  const tail = sortedRets.filter((r) => r <= histVarRet);
  const histCvarRet = tail.length > 0 ? mean(tail) : histVarRet;

  const zAlpha = normPpf(alpha);
  const paramVarRet = dailyMean + zAlpha * dailyStd;
  const paramCvarRet = dailyMean - dailyStd * (normPdf(zAlpha) / alpha);

  const histVarLossPct = Math.max(0.0, -histVarRet * 100.0);
  const paramVarLossPct = Math.max(0.0, -paramVarRet * 100.0);
  const histCvarLossPct = Math.max(0.0, -histCvarRet * 100.0);
  const paramCvarLossPct = Math.max(0.0, -paramCvarRet * 100.0);

  const dd = computeDrawdownStats(dates, portReturns);
  let ddSeries = dd.series;
  if (ddSeries.length > 300) {
    const step = Math.max(1, Math.floor(ddSeries.length / 300));
    const sampled = ddSeries.filter((_, i) => i % step === 0);
    if (sampled[sampled.length - 1].date !== ddSeries[ddSeries.length - 1].date) {
      sampled.push(ddSeries[ddSeries.length - 1]);
    }
    ddSeries = sampled;
  }

  let beta: number | null = null;
  let jensensAlphaPct: number | null = null;
  let treynor: number | null = null;
  let trackingErrorPct: number | null = null;
  let infoRatio: number | null = null;

  if (benchReturns && benchReturns.length === portReturns.length) {
    const varB = sampleVariance(benchReturns);
    if (varB > 1e-12) {
      beta = covariance(portReturns, benchReturns) / varB;
      const benchAnnRet = mean(benchReturns) * TRADING_DAYS_PER_YEAR;
      jensensAlphaPct = (annReturn - (rfDec + beta * (benchAnnRet - rfDec))) * 100.0;
      if (Math.abs(beta) > 1e-6) treynor = (annReturn - rfDec) / beta;
    }
    const activeRets = portReturns.map((p, i) => p - benchReturns[i]);
    const teAnn = sampleStd(activeRets) * Math.sqrt(TRADING_DAYS_PER_YEAR);
    trackingErrorPct = teAnn * 100.0;
    if (teAnn > 1e-9) infoRatio = (mean(activeRets) * TRADING_DAYS_PER_YEAR) / teAnn;
  }

  const minR = Math.min(...portReturns) * 100.0;
  const maxR = Math.max(...portReturns) * 100.0;
  const span = Math.max(0.5, maxR - minR);
  const bins = 16;
  const stepW = span / bins;
  const histBuckets: any[] = [];
  for (let b = 0; b < bins; b++) {
    const lo = minR + b * stepW;
    const hi = lo + stepW;
    const cnt =
      b === bins - 1
        ? portReturns.filter((r) => r * 100.0 >= lo && r * 100.0 <= hi + 1e-9).length
        : portReturns.filter((r) => r * 100.0 >= lo && r * 100.0 < hi).length;
    histBuckets.push({
      bucket: `${lo.toFixed(1)}% to ${hi.toFixed(1)}%`,
      midpointPct: roundTo(0.5 * (lo + hi), 2),
      count: cnt,
    });
  }

  return {
    metrics: {
      annualizedVolatilityPct: roundTo(annVol * 100.0, 2),
      dailyStdDevPct: roundTo(dailyStd * 100.0, 3),
      monthlyStdDevPct: roundTo(monthlyStd * 100.0, 2),
      downsideDeviationPct: roundTo(downsideDevAnn * 100.0, 2),
      sharpeRatio: sharpe !== null ? roundTo(sharpe, 3) : null,
      sortinoRatio: sortino !== null ? roundTo(sortino, 3) : null,
      treynorRatio: treynor !== null ? roundTo(treynor, 3) : null,
      maxDrawdownPct: dd.maxDd,
      maxDrawdownPeakDate: dd.peakDate,
      maxDrawdownTroughDate: dd.troughDate,
      maxDrawdownRecoveryDate: dd.recoveryDate,
      currentDrawdownPct: dd.currentDdPct,
      beta: beta !== null ? roundTo(beta, 3) : null,
      jensensAlphaPct: jensensAlphaPct !== null ? roundTo(jensensAlphaPct, 2) : null,
      historicalVarPct: roundTo(histVarLossPct, 2),
      parametricVarPct: roundTo(paramVarLossPct, 2),
      historicalCvarPct: roundTo(histCvarLossPct, 2),
      parametricCvarPct: roundTo(paramCvarLossPct, 2),
      historicalVarDollars: roundTo(portfolioValue * (histVarLossPct / 100.0), 2),
      parametricVarDollars: roundTo(portfolioValue * (paramVarLossPct / 100.0), 2),
      historicalCvarDollars: roundTo(portfolioValue * (histCvarLossPct / 100.0), 2),
      trackingErrorPct: trackingErrorPct !== null ? roundTo(trackingErrorPct, 2) : null,
      informationRatio: infoRatio !== null ? roundTo(infoRatio, 3) : null,
    },
    drawdownSeries: ddSeries,
    returnDistribution: histBuckets,
  };
}

function analyzePortfolioRisk(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const benchmarkTicker = String(payload.benchmark || 'SPY').toUpperCase();
  const rfAnnualPct = Number(payload.riskFreeRatePct ?? 4.25);
  const confidenceLevel = Number(payload.confidenceLevel ?? 0.95);
  const period = String(payload.period || '1Y');
  const metaIn = payload.meta || {};

  const totalVal = holdings.reduce(
    (s, h) => s + Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0),
    0
  );

  const built = buildPortfolioReturnSeries(holdings, seriesMap);
  let alignedDates = built.dates;
  let alignedPortReturns = built.portReturns;
  let missingFilled = built.missingFilled;
  let benchReturns: number[] | null = null;

  if (built.dates.length > 0 && seriesMap[benchmarkTicker] && Object.keys(built.weights).length > 0) {
    const wKeys = Object.keys(built.weights);
    const allTickers = wKeys.includes(benchmarkTicker) ? wKeys : [...wKeys, benchmarkTicker];
    const aligned = alignPriceSeries(seriesMap, allTickers, true);
    if (aligned.dates.length >= 2 && aligned.aligned[benchmarkTicker]) {
      alignedDates = aligned.dates;
      missingFilled = Math.max(missingFilled, aligned.missingFilled);
      benchReturns = computeSimpleReturns(aligned.aligned[benchmarkTicker]);
      const assetRets: Record<string, number[]> = {};
      for (const t of wKeys) assetRets[t] = computeSimpleReturns(aligned.aligned[t]);
      alignedPortReturns = benchReturns.map((_, i) =>
        wKeys.reduce((acc, t) => acc + built.weights[t] * assetRets[t][i], 0)
      );
    }
  }

  const res = computeRiskMetricsFromReturns(
    alignedPortReturns,
    benchReturns,
    alignedDates,
    totalVal,
    rfAnnualPct,
    confidenceLevel
  );

  return {
    metrics: res.metrics,
    drawdownSeries: res.drawdownSeries,
    returnDistribution: res.returnDistribution,
    classifications: {
      historicalObservations: [
        'Maximum Drawdown & Peak/Trough/Recovery dates',
        'Historical 1-Day Value at Risk (empirical quantile)',
        'Historical Conditional Value at Risk (Expected Shortfall)',
        'Daily & Monthly realized return distribution',
      ],
      statisticalEstimates: [
        'Annualized Volatility & Downside Deviation (252-day scaling)',
        'Sharpe, Sortino, Treynor & Information Ratios',
        "OLS Portfolio Beta, Jensen's Alpha & Tracking Error",
        'Parametric Normal VaR & CVaR (mean-variance normal assumption)',
      ],
      forwardAssumptions: [
        `Risk-Free Rate fixed at ${rfAnnualPct.toFixed(2)}% annual (${metaIn.riskFreeRateSource || 'Treasury yield'})`,
        'VaR/CVaR confidence interval assumes stationary return distribution over 1-day horizon',
      ],
    },
    config: {
      period,
      benchmark: benchmarkTicker,
      riskFreeRatePct: rfAnnualPct,
      confidenceLevel,
    },
    meta: {
      ...metaIn,
      tradingDaysAligned: alignedDates.length,
      startDate: alignedDates[0] ?? null,
      endDate: alignedDates[alignedDates.length - 1] ?? null,
      missingObservationsHandled: missingFilled,
    },
  };
}

// -------------------------------------------------------------
// Benchmark Comparison
// -------------------------------------------------------------
function analyzeBenchmarkComparison(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const benchmarkTicker = String(payload.benchmark || 'SPY').toUpperCase();
  const benchmarkName = String(payload.benchmarkName || benchmarkTicker);
  const rfAnnualPct = Number(payload.riskFreeRatePct ?? 4.25);
  const metaIn = payload.meta || {};

  const { weights } = buildPortfolioReturnSeries(holdings, seriesMap);
  const emptyResp = {
    benchmark: { ticker: benchmarkTicker, name: benchmarkName },
    metrics: {
      portfolioCumulativePct: 0.0,
      benchmarkCumulativePct: 0.0,
      excessReturnPct: 0.0,
      portfolioCagrPct: null,
      benchmarkCagrPct: null,
      portfolioVolPct: 0.0,
      benchmarkVolPct: 0.0,
      relativeVolRatio: null,
      portfolioSharpe: null,
      benchmarkSharpe: null,
      beta: null,
      jensensAlphaPct: null,
      trackingErrorPct: null,
      informationRatio: null,
      portfolioMaxDrawdownPct: 0.0,
      benchmarkMaxDrawdownPct: 0.0,
      correlation: null,
      upCapturePct: null,
      downCapturePct: null,
    },
    series: [],
    rollingSeries: [],
    meta: metaIn,
  };

  const wKeys = Object.keys(weights);
  if (wKeys.length === 0 || !seriesMap[benchmarkTicker]) return emptyResp;

  const allTickers = wKeys.includes(benchmarkTicker) ? wKeys : [...wKeys, benchmarkTicker];
  const { dates, aligned, missingFilled } = alignPriceSeries(seriesMap, allTickers, true);
  if (dates.length < 3 || !aligned[benchmarkTicker]) return emptyResp;

  const assetRets: Record<string, number[]> = {};
  for (const t of wKeys) assetRets[t] = computeSimpleReturns(aligned[t]);
  const benchRets = computeSimpleReturns(aligned[benchmarkTicker]);
  const n = benchRets.length;
  const portRets = benchRets.map((_, i) => wKeys.reduce((acc, t) => acc + weights[t] * assetRets[t][i], 0));

  const portIdx = [100.0];
  const benchIdx = [100.0];
  for (let i = 0; i < n; i++) {
    portIdx.push(portIdx[portIdx.length - 1] * (1.0 + portRets[i]));
    benchIdx.push(benchIdx[benchIdx.length - 1] * (1.0 + benchRets[i]));
  }

  const portCum = (portIdx[portIdx.length - 1] / 100.0 - 1.0) * 100.0;
  const benchCum = (benchIdx[benchIdx.length - 1] / 100.0 - 1.0) * 100.0;
  const excess = portCum - benchCum;

  const years = n / TRADING_DAYS_PER_YEAR;
  const portCagr = years > 0 && portIdx[portIdx.length - 1] > 0 ? (Math.pow(portIdx[portIdx.length - 1] / 100.0, 1.0 / years) - 1.0) * 100.0 : null;
  const benchCagr = years > 0 && benchIdx[benchIdx.length - 1] > 0 ? (Math.pow(benchIdx[benchIdx.length - 1] / 100.0, 1.0 / years) - 1.0) * 100.0 : null;

  const portVol = sampleStd(portRets) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
  const benchVol = sampleStd(benchRets) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
  const relVol = benchVol > 1e-9 ? portVol / benchVol : null;

  const rfDec = rfAnnualPct / 100.0;
  const portAnnRet = mean(portRets) * TRADING_DAYS_PER_YEAR;
  const benchAnnRet = mean(benchRets) * TRADING_DAYS_PER_YEAR;
  const portSharpe = portVol > 1e-9 ? (portAnnRet - rfDec) / (portVol / 100.0) : null;
  const benchSharpe = benchVol > 1e-9 ? (benchAnnRet - rfDec) / (benchVol / 100.0) : null;

  const varB = sampleVariance(benchRets);
  const beta = varB > 1e-12 ? covariance(portRets, benchRets) / varB : null;
  const alphaPct = beta !== null ? (portAnnRet - (rfDec + beta * (benchAnnRet - rfDec))) * 100.0 : null;
  const corr = correlation(portRets, benchRets);

  const active = portRets.map((p, i) => p - benchRets[i]);
  const te = sampleStd(active) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
  const ir = te > 1e-9 ? (mean(active) * TRADING_DAYS_PER_YEAR) / (te / 100.0) : null;

  const portDd = computeDrawdownStats(dates, portRets);
  const benchDd = computeDrawdownStats(dates, benchRets);

  const upP = portRets.filter((_, i) => benchRets[i] > 0);
  const upB = benchRets.filter((b) => b > 0);
  const dnP = portRets.filter((_, i) => benchRets[i] < 0);
  const dnB = benchRets.filter((b) => b < 0);
  const upCap = upB.length > 0 && Math.abs(mean(upB)) > 1e-9 ? (mean(upP) / mean(upB)) * 100.0 : null;
  const dnCap = dnB.length > 0 && Math.abs(mean(dnB)) > 1e-9 ? (mean(dnP) / mean(dnB)) * 100.0 : null;

  const fullSeries = dates.map((d, i) => {
    const pDd = portDd.series[i].drawdownPct;
    const bDd = benchDd.series[i].drawdownPct;
    return {
      date: d,
      portfolioIndexed: roundTo(portIdx[i], 2),
      benchmarkIndexed: roundTo(benchIdx[i], 2),
      excessPct: roundTo(portIdx[i] - benchIdx[i], 2),
      portfolioDrawdownPct: pDd,
      benchmarkDrawdownPct: bDd,
      relativeDrawdownPct: roundTo(pDd - bDd, 2),
    };
  });

  const step = Math.max(1, Math.floor(fullSeries.length / 250));
  const sampledSeries = fullSeries.filter((_, i) => i % step === 0);
  if (sampledSeries[sampledSeries.length - 1].date !== fullSeries[fullSeries.length - 1].date) {
    sampledSeries.push(fullSeries[fullSeries.length - 1]);
  }

  const win = n >= 90 ? 60 : Math.max(10, Math.floor(n / 3));
  const rollingFull: any[] = [];
  if (n >= win) {
    for (let i = win; i <= n; i++) {
      const pw = portRets.slice(i - win, i);
      const bw = benchRets.slice(i - win, i);
      const vb = sampleVariance(bw);
      const rb = vb > 1e-12 ? covariance(pw, bw) / vb : null;
      let ra: number | null = null;
      if (rb !== null) {
        const pAnn = mean(pw) * TRADING_DAYS_PER_YEAR;
        const bAnn = mean(bw) * TRADING_DAYS_PER_YEAR;
        ra = (pAnn - (rfDec + rb * (bAnn - rfDec))) * 100.0;
      }
      const actW = pw.map((p, idx) => p - bw[idx]);
      const rte = sampleStd(actW) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
      rollingFull.push({
        date: dates[i],
        rollingBeta: rb !== null ? roundTo(rb, 3) : null,
        rollingAlphaPct: ra !== null ? roundTo(ra, 2) : null,
        rollingTrackingErrorPct: roundTo(rte, 2),
      });
    }
  }

  const rStep = rollingFull.length > 0 ? Math.max(1, Math.floor(rollingFull.length / 180)) : 1;
  const sampledRolling = rollingFull.filter((_, i) => i % rStep === 0);
  if (rollingFull.length > 0 && sampledRolling[sampledRolling.length - 1].date !== rollingFull[rollingFull.length - 1].date) {
    sampledRolling.push(rollingFull[rollingFull.length - 1]);
  }

  return {
    benchmark: { ticker: benchmarkTicker, name: benchmarkName },
    metrics: {
      portfolioCumulativePct: roundTo(portCum, 2),
      benchmarkCumulativePct: roundTo(benchCum, 2),
      excessReturnPct: roundTo(excess, 2),
      portfolioCagrPct: portCagr !== null ? roundTo(portCagr, 2) : null,
      benchmarkCagrPct: benchCagr !== null ? roundTo(benchCagr, 2) : null,
      portfolioVolPct: roundTo(portVol, 2),
      benchmarkVolPct: roundTo(benchVol, 2),
      relativeVolRatio: relVol !== null ? roundTo(relVol, 3) : null,
      portfolioSharpe: portSharpe !== null ? roundTo(portSharpe, 3) : null,
      benchmarkSharpe: benchSharpe !== null ? roundTo(benchSharpe, 3) : null,
      beta: beta !== null ? roundTo(beta, 3) : null,
      jensensAlphaPct: alphaPct !== null ? roundTo(alphaPct, 2) : null,
      trackingErrorPct: roundTo(te, 2),
      informationRatio: ir !== null ? roundTo(ir, 3) : null,
      portfolioMaxDrawdownPct: portDd.maxDd ?? 0.0,
      benchmarkMaxDrawdownPct: benchDd.maxDd ?? 0.0,
      correlation: roundTo(corr, 3),
      upCapturePct: upCap !== null ? roundTo(upCap, 1) : null,
      downCapturePct: dnCap !== null ? roundTo(dnCap, 1) : null,
    },
    series: sampledSeries,
    rollingSeries: sampledRolling,
    meta: {
      ...metaIn,
      tradingDaysAligned: dates.length,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      missingObservationsHandled: missingFilled,
    },
  };
}

// -------------------------------------------------------------
// Diversification & Correlation Engine
// -------------------------------------------------------------
function analyzeDiversification(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const metaIn = payload.meta || {};

  const { dates, assetReturns, weights, missingFilled } = buildPortfolioReturnSeries(holdings, seriesMap);
  const tickers = Object.keys(weights);

  if (tickers.length === 0 || dates.length < 3) {
    return {
      tickers,
      correlationMatrix: [],
      covarianceMatrixAnnualized: [],
      rollingCorrelations: [],
      riskContributions: [],
      summary: {
        portfolioVolatilityPct: 0.0,
        weightedAvgVolatilityPct: 0.0,
        diversificationBenefitPct: 0.0,
        diversificationRatio: 1.0,
        averagePairwiseCorrelation: null,
        highlyCorrelatedPairs: [],
        sectorConcentration: [],
      },
      education:
        'Owning multiple tickers does not guarantee diversification if those companies share common macroeconomic or sector risk factors (e.g., owning five mega-cap semiconductor or software stocks). True diversification requires assets whose return streams exhibit low or negative pairwise correlation.',
      meta: metaIn,
    };
  }

  const retMatrix = tickers.map((t) => assetReturns[t]);
  const wVec = tickers.map((t) => weights[t]);

  const corrMat = computeCorrelationMatrix(retMatrix);
  const covAnn = computeCovarianceMatrix(retMatrix, true);

  const portVar = Math.max(0.0, quadForm(wVec, covAnn));
  const portVol = Math.sqrt(portVar);
  const sigmaW = matVec(covAnn, wVec);

  const standaloneVols = tickers.map((_, i) => Math.sqrt(Math.max(0.0, covAnn[i][i])));
  const weightedAvgVol = tickers.reduce((acc, _, i) => acc + wVec[i] * standaloneVols[i], 0);
  const divRatio = portVol > 1e-9 ? weightedAvgVol / portVol : 1.0;
  const divBenefitPct = weightedAvgVol > 1e-9 ? ((weightedAvgVol - portVol) / weightedAvgVol) * 100.0 : 0.0;

  const riskContributions = tickers
    .map((t, i) => {
      const mcr = portVol > 1e-9 ? sigmaW[i] / portVol : 0.0;
      const ccr = wVec[i] * mcr;
      const prc = portVol > 1e-9 ? (ccr / portVol) * 100.0 : tickers.length === 1 ? 100.0 : 0.0;
      return {
        ticker: t,
        weightPct: roundTo(wVec[i] * 100.0, 2),
        standaloneVolPct: roundTo(standaloneVols[i] * 100.0, 2),
        marginalRiskPct: roundTo(mcr * 100.0, 2),
        componentRiskPct: roundTo(ccr * 100.0, 2),
        riskContributionPct: roundTo(prc, 2),
      };
    })
    .sort((a, b) => b.riskContributionPct - a.riskContributionPct);

  const pairwiseCorrs: number[] = [];
  const highPairs: { pair: string; correlation: number }[] = [];
  for (let i = 0; i < tickers.length; i++) {
    for (let j = i + 1; j < tickers.length; j++) {
      const cVal = corrMat[i][j];
      pairwiseCorrs.push(cVal);
      if (Math.abs(cVal) >= 0.7) {
        highPairs.push({
          pair: `${tickers[i]} / ${tickers[j]}`,
          correlation: roundTo(cVal, 3),
        });
      }
    }
  }
  highPairs.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
  const avgCorr = pairwiseCorrs.length > 0 ? pairwiseCorrs.reduce((a, b) => a + b, 0) / pairwiseCorrs.length : null;

  const pairCandidates: { wSum: number; i: number; j: number }[] = [];
  for (let i = 0; i < tickers.length; i++) {
    for (let j = i + 1; j < tickers.length; j++) {
      pairCandidates.push({ wSum: wVec[i] + wVec[j], i, j });
    }
  }
  pairCandidates.sort((a, b) => b.wSum - a.wSum);

  const nRets = retMatrix[0].length;
  const win = nRets >= 90 ? 60 : Math.max(10, Math.floor(nRets / 3));
  const rollingCorrs: any[] = [];
  if (nRets >= win) {
    for (const { i, j } of pairCandidates.slice(0, 4)) {
      const rI = retMatrix[i];
      const rJ = retMatrix[j];
      const pts: { date: string; correlation: number }[] = [];
      const step = Math.max(1, Math.floor((nRets - win) / 120));
      for (let idx = win; idx <= nRets; idx += step) {
        const cRoll = correlation(rI.slice(idx - win, idx), rJ.slice(idx - win, idx));
        pts.push({ date: dates[idx], correlation: roundTo(cRoll, 3) });
      }
      if (pts.length > 0 && pts[pts.length - 1].date !== dates[dates.length - 1]) {
        pts.push({
          date: dates[dates.length - 1],
          correlation: roundTo(correlation(rI.slice(-win), rJ.slice(-win)), 3),
        });
      }
      rollingCorrs.push({
        pair: `${tickers[i]} vs ${tickers[j]}`,
        series: pts,
      });
    }
  }

  const sectorMap: Record<string, number> = {};
  const totalVal = holdings.reduce(
    (s, h) => s + Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0),
    0
  );
  for (const h of holdings) {
    const sec = h.sector || 'Other';
    const val = Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0);
    sectorMap[sec] = (sectorMap[sec] || 0) + val;
  }
  const sectorConc = Object.entries(sectorMap)
    .sort((a, b) => b[1] - a[1])
    .map(([sec, val]) => ({
      sector: sec,
      weightPct: roundTo(totalVal > 0 ? (val / totalVal) * 100.0 : 0.0, 2),
    }));

  return {
    tickers,
    correlationMatrix: corrMat.map((row) => row.map((v) => roundTo(v, 3))),
    covarianceMatrixAnnualized: covAnn.map((row) => row.map((v) => roundTo(v, 6))),
    rollingCorrelations: rollingCorrs,
    riskContributions,
    summary: {
      portfolioVolatilityPct: roundTo(portVol * 100.0, 2),
      weightedAvgVolatilityPct: roundTo(weightedAvgVol * 100.0, 2),
      diversificationBenefitPct: roundTo(divBenefitPct, 2),
      diversificationRatio: roundTo(divRatio, 3),
      averagePairwiseCorrelation: avgCorr !== null ? roundTo(avgCorr, 3) : null,
      highlyCorrelatedPairs: highPairs,
      sectorConcentration: sectorConc,
    },
    education:
      'Owning many positions does not automatically reduce portfolio risk if those holdings share high positive correlation (for example, multiple large-cap technology stocks moving together during macro selloffs). Diversification benefits arise when weighted average standalone volatility exceeds total portfolio volatility (Diversification Ratio > 1.0).',
    meta: {
      ...metaIn,
      tradingDaysAligned: dates.length,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      missingObservationsHandled: missingFilled,
    },
  };
}

// -------------------------------------------------------------
// Modern Portfolio Theory (MPT) & Risk Parity Optimization
// -------------------------------------------------------------
function projectCappedSimplex(v: number[], upper = 1.0): number[] {
  const n = v.length;
  if (n === 0) return [];
  const u = Math.max(upper, 1.0 / n);
  if (u >= 1.0 && n === 1) return [1.0];

  let lo = Math.min(...v) - u - 1.0;
  let hi = Math.max(...v) + 1.0;
  for (let iter = 0; iter < 70; iter++) {
    const mid = 0.5 * (lo + hi);
    let s = 0;
    for (let i = 0; i < n; i++) s += Math.min(u, Math.max(0.0, v[i] - mid));
    if (s > 1.0) lo = mid;
    else hi = mid;
  }
  const nu = 0.5 * (lo + hi);
  const w = v.map((x) => Math.min(u, Math.max(0.0, x - nu)));
  const total = w.reduce((a, b) => a + b, 0);
  return total > 0 ? w.map((x) => x / total) : w;
}

function portfolioStats(weights: number[], muAnn: number[], covAnn: number[][], rfDec: number) {
  let ret = 0;
  for (let i = 0; i < weights.length; i++) ret += weights[i] * muAnn[i];
  const variance = Math.max(0.0, quadForm(weights, covAnn));
  const vol = Math.sqrt(variance);
  const sharpe = vol > 1e-9 ? (ret - rfDec) / vol : 0.0;
  return { ret, vol, sharpe };
}

function solveMinVariance(covAnn: number[][], maxWeight = 1.0, iters = 350): number[] {
  const n = covAnn.length;
  if (n === 0) return [];
  if (n === 1) return [1.0];
  const u = Math.max(maxWeight, 1.0 / n);
  let w = new Array(n).fill(1.0 / n);
  let trace = 0;
  for (let i = 0; i < n; i++) trace += covAnn[i][i];
  const L = Math.max(1e-6, 2.0 * trace);
  const step = 1.0 / L;

  for (let iter = 0; iter < iters; iter++) {
    const mv = matVec(covAnn, w);
    const cand = w.map((wi, i) => wi - step * 2.0 * mv[i]);
    const wNext = projectCappedSimplex(cand, u);
    let diff = 0;
    for (let i = 0; i < n; i++) diff += Math.abs(wNext[i] - w[i]);
    w = wNext;
    if (diff < 1e-8) break;
  }
  return w;
}

function solveMeanVarianceTarget(
  muAnn: number[],
  covAnn: number[][],
  riskAversion: number,
  maxWeight = 1.0,
  iters = 250,
  wInit?: number[]
): number[] {
  const n = muAnn.length;
  if (n === 0) return [];
  if (n === 1) return [1.0];
  const u = Math.max(maxWeight, 1.0 / n);
  let w = wInit && wInit.length === n ? [...wInit] : new Array(n).fill(1.0 / n);
  let trace = 0;
  for (let i = 0; i < n; i++) trace += covAnn[i][i];
  const L = Math.max(1e-4, riskAversion * trace + 1.0);
  const step = 1.0 / L;

  for (let iter = 0; iter < iters; iter++) {
    const covW = matVec(covAnn, w);
    const cand = w.map((wi, i) => wi - step * (riskAversion * covW[i] - muAnn[i]));
    const wNext = projectCappedSimplex(cand, u);
    let diff = 0;
    for (let i = 0; i < n; i++) diff += Math.abs(wNext[i] - w[i]);
    w = wNext;
    if (diff < 1e-7) break;
  }
  return w;
}

function solveMaxSharpe(muAnn: number[], covAnn: number[][], rfDec: number, maxWeight = 1.0): number[] {
  const n = muAnn.length;
  if (n === 0) return [];
  if (n === 1) return [1.0];
  const u = Math.max(maxWeight, 1.0 / n);
  let bestW = solveMinVariance(covAnn, u);
  let bestSharpe = portfolioStats(bestW, muAnn, covAnn, rfDec).sharpe;

  for (const lam of [0.05, 0.15, 0.35, 0.75, 1.5, 3.0, 6.0, 12.0, 25.0, 60.0, 150.0]) {
    const cand = solveMeanVarianceTarget(muAnn, covAnn, lam, u, 300);
    const sh = portfolioStats(cand, muAnn, covAnn, rfDec).sharpe;
    if (sh > bestSharpe) {
      bestSharpe = sh;
      bestW = cand;
    }
  }

  let w = [...bestW];
  let lr = 0.05;
  for (let iter = 0; iter < 250; iter++) {
    const { ret, vol, sharpe } = portfolioStats(w, muAnn, covAnn, rfDec);
    if (vol <= 1e-8) break;
    const covW = matVec(covAnn, w);
    const cand = projectCappedSimplex(
      w.map((wi, i) => wi + lr * ((muAnn[i] * vol - (ret - rfDec) * (covW[i] / vol)) / (vol * vol))),
      u
    );
    const shNew = portfolioStats(cand, muAnn, covAnn, rfDec).sharpe;
    if (shNew > sharpe + 1e-9) {
      w = cand;
      if (shNew > bestSharpe) {
        bestSharpe = shNew;
        bestW = [...w];
      }
    } else {
      lr *= 0.5;
      if (lr < 1e-5) break;
    }
  }
  return bestW;
}

function solveRiskParity(covAnn: number[][], maxWeight = 1.0, iters = 350): number[] {
  const n = covAnn.length;
  if (n === 0) return [];
  if (n === 1) return [1.0];
  const u = Math.max(maxWeight, 1.0 / n);
  const invVols = covAnn.map((_, i) => 1.0 / Math.sqrt(Math.max(1e-8, covAnn[i][i])));
  const s = invVols.reduce((a, b) => a + b, 0);
  let w = invVols.map((iv) => iv / s);

  for (let iter = 0; iter < iters; iter++) {
    const covW = matVec(covAnn, w);
    let variance = 0;
    for (let i = 0; i < n; i++) variance += w[i] * covW[i];
    variance = Math.max(1e-12, variance);
    const targetRc = variance / n;
    let wNew = w.map((wi, i) => {
      const rcI = Math.max(1e-12, wi * covW[i]);
      const ratio = Math.sqrt(targetRc / rcI);
      return Math.min(u, Math.max(1e-6, wi * (0.5 + 0.5 * ratio)));
    });
    const tot = wNew.reduce((a, b) => a + b, 0);
    wNew = wNew.map((x) => x / tot);
    let diff = 0;
    for (let i = 0; i < n; i++) diff += Math.abs(wNew[i] - w[i]);
    w = wNew;
    if (diff < 1e-8) break;
  }

  if (w.some((x) => x > u + 1e-6)) w = projectCappedSimplex(w, u);
  return w;
}

function optimizePortfolio(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const rfAnnualPct = Number(payload.riskFreeRatePct ?? 4.25);
  const maxWeightPct = Number(payload.maxWeightPct ?? 100.0);
  const metaIn = payload.meta || {};

  const { dates, assetReturns, weights: currentWeights, missingFilled } = buildPortfolioReturnSeries(holdings, seriesMap);
  const tickers = Object.keys(currentWeights);

  if (tickers.length === 0 || dates.length < 5) {
    return {
      tickers,
      current: { name: 'Current Portfolio', weights: {}, expectedReturnPct: 0.0, volatilityPct: 0.0, sharpeRatio: 0.0 },
      minVariance: { name: 'Minimum Variance', weights: {}, expectedReturnPct: 0.0, volatilityPct: 0.0, sharpeRatio: 0.0 },
      maxSharpe: { name: 'Maximum Sharpe Ratio', weights: {}, expectedReturnPct: 0.0, volatilityPct: 0.0, sharpeRatio: 0.0 },
      equalWeight: { name: 'Equal Weight (1/N)', weights: {}, expectedReturnPct: 0.0, volatilityPct: 0.0, sharpeRatio: 0.0 },
      riskParity: { name: 'Risk Parity (ERC)', weights: {}, expectedReturnPct: 0.0, volatilityPct: 0.0, sharpeRatio: 0.0 },
      efficientFrontier: [],
      proposedChanges: [],
      constraints: { longOnly: true, maxWeightPct, riskFreeRatePct: rfAnnualPct },
      methodology: {
        explanation: 'Add at least 2 assets with historical price history to construct an efficient frontier.',
        limitations: [],
      },
      meta: metaIn,
    };
  }

  const retMat = tickers.map((t) => assetReturns[t]);
  const muAnn = retMat.map((r) => mean(r) * TRADING_DAYS_PER_YEAR);
  const covAnn = computeCovarianceMatrix(retMat, true);
  const rfDec = rfAnnualPct / 100.0;
  const maxW = Math.max(1.0 / tickers.length, Math.min(1.0, maxWeightPct / 100.0));

  const wCurr = tickers.map((t) => currentWeights[t]);
  const wMinV = solveMinVariance(covAnn, maxW);
  const wMaxS = solveMaxSharpe(muAnn, covAnn, rfDec, maxW);
  const wEq = new Array(tickers.length).fill(1.0 / tickers.length);
  const wRp = solveRiskParity(covAnn, maxW);

  const formatPort = (name: string, w: number[]) => {
    const { ret, vol, sharpe } = portfolioStats(w, muAnn, covAnn, rfDec);
    const weightsObj: Record<string, number> = {};
    for (let i = 0; i < tickers.length; i++) weightsObj[tickers[i]] = roundTo(w[i] * 100.0, 2);
    return {
      name,
      weights: weightsObj,
      expectedReturnPct: roundTo(ret * 100.0, 2),
      volatilityPct: roundTo(vol * 100.0, 2),
      sharpeRatio: roundTo(sharpe, 3),
    };
  };

  const lambdas = [
    2500.0, 1200.0, 700.0, 400.0, 250.0, 160.0, 110.0, 80.0, 55.0, 40.0,
    28.0, 20.0, 14.0, 10.0, 7.0, 5.0, 3.5, 2.5, 1.8, 1.2, 0.8, 0.5, 0.25, 0.1, 0.03, 0.005,
  ];
  const frontierPts: any[] = [];
  const seenVol = new Set<number>();
  let wWarm = [...wMinV];
  for (const lam of lambdas) {
    const wf = solveMeanVarianceTarget(muAnn, covAnn, lam, maxW, 180, wWarm);
    wWarm = wf;
    const { ret, vol, sharpe } = portfolioStats(wf, muAnn, covAnn, rfDec);
    const vKey = roundTo(vol * 100.0, 2);
    if (!seenVol.has(vKey)) {
      seenVol.add(vKey);
      frontierPts.push({
        expectedReturnPct: roundTo(ret * 100.0, 2),
        volatilityPct: vKey,
        sharpeRatio: roundTo(sharpe, 3),
      });
    }
  }
  frontierPts.sort((a, b) => a.volatilityPct - b.volatilityPct);

  const proposed = tickers.map((t, i) => {
    const cw = wCurr[i] * 100.0;
    const msw = wMaxS[i] * 100.0;
    const rpw = wRp[i] * 100.0;
    return {
      ticker: t,
      currentWeightPct: roundTo(cw, 2),
      minVarWeightPct: roundTo(wMinV[i] * 100.0, 2),
      maxSharpeWeightPct: roundTo(msw, 2),
      riskParityWeightPct: roundTo(rpw, 2),
      deltaMaxSharpePct: roundTo(msw - cw, 2),
      deltaRiskParityPct: roundTo(rpw - cw, 2),
    };
  });

  return {
    tickers,
    current: formatPort('Current Portfolio', wCurr),
    minVariance: formatPort('Minimum Variance', wMinV),
    maxSharpe: formatPort('Maximum Sharpe Ratio', wMaxS),
    equalWeight: formatPort('Equal Weight (1/N)', wEq),
    riskParity: formatPort('Risk Parity (ERC)', wRp),
    efficientFrontier: frontierPts,
    proposedChanges: proposed,
    constraints: {
      longOnly: true,
      maxWeightPct: roundTo(maxW * 100.0, 1),
      riskFreeRatePct: rfAnnualPct,
    },
    methodology: {
      explanation:
        'Markowitz Mean-Variance Optimization solves for portfolio weights on the bounded long-only simplex (0% <= w_i <= maxCap, sum w_i = 100%) using annualized historical mean returns and sample covariance. Risk Parity solves for weights where each holding contributes an equal share of total portfolio variance.',
      limitations: [
        'Sample historical mean returns carry high estimation error and can cause corner-solution allocations without weight caps.',
        'Variance-covariance matrices assume stationary linear correlations and may underestimate tail co-movement during crises.',
        'Outputs are hypothetical analytical benchmarks — no trades or account modifications are performed.',
      ],
    },
    meta: {
      ...metaIn,
      tradingDaysAligned: dates.length,
      startDate: dates[0],
      endDate: dates[dates.length - 1],
      missingObservationsHandled: missingFilled,
    },
  };
}

// -------------------------------------------------------------
// Historical Strategy Backtesting
// -------------------------------------------------------------
function shouldRebalance(prevDate: string, currDate: string, freq: string): boolean {
  if (freq === 'none') return false;
  if (freq === 'monthly') return prevDate.slice(0, 7) !== currDate.slice(0, 7);
  if (freq === 'quarterly') {
    const pq = Math.floor((Number(prevDate.slice(5, 7)) - 1) / 3);
    const cq = Math.floor((Number(currDate.slice(5, 7)) - 1) / 3);
    return prevDate.slice(0, 4) !== currDate.slice(0, 4) || pq !== cq;
  }
  if (freq === 'annual') return prevDate.slice(0, 4) !== currDate.slice(0, 4);
  return false;
}

function runHistoricalBacktest(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const dividendsMap: Record<string, { date?: string; amount?: number }[]> = payload.dividendsMap || {};
  const benchmarkTicker = String(payload.benchmarkTicker || 'SPY').toUpperCase();
  const initialCapital = Math.max(100.0, Number(payload.initialCapital ?? 10000.0));
  const rebalanceFreq = String(payload.rebalanceFrequency || 'quarterly').toLowerCase();
  const strategy = String(payload.strategy || 'current').toLowerCase();
  const customWeights: Record<string, number> = payload.customWeights || {};
  const recurringContrib = Math.max(0.0, Number(payload.recurringContribution ?? 0.0));
  const txCostBps = Math.max(0.0, Number(payload.transactionCostBps ?? 5.0));
  const reinvestDividends = payload.reinvestDividends !== false;
  const rfAnnualPct = Number(payload.riskFreeRatePct ?? 4.25);
  const metaIn = payload.meta || {};

  const rawWeights: Record<string, number> = {};
  for (const h of holdings) {
    const t = String(h.ticker || '').toUpperCase();
    const val = Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0);
    if (t && val > 0 && seriesMap[t]) rawWeights[t] = (rawWeights[t] || 0) + val;
  }

  const tickers = Object.keys(rawWeights);
  if (tickers.length === 0 || !seriesMap[benchmarkTicker]) {
    return {
      error: 'Insufficient aligned historical market data for backtest.',
      equityCurve: [],
      meta: metaIn,
    };
  }

  const allTickers = tickers.includes(benchmarkTicker) ? tickers : [...tickers, benchmarkTicker];
  const { dates, aligned: alignedClose, missingFilled } = alignPriceSeries(seriesMap, allTickers, false);
  if (dates.length < 5) {
    return {
      error: 'Fewer than 5 overlapping trading days available across selected assets and benchmark.',
      equityCurve: [],
      meta: metaIn,
    };
  }

  const divLookup: Record<string, Map<string, number>> = {};
  for (const t of allTickers) {
    const dMap = new Map<string, number>();
    for (const ev of dividendsMap[t] || []) {
      const d = ev.date;
      const amt = Number(ev.amount || 0);
      if (d && amt > 0) dMap.set(d, (dMap.get(d) || 0) + amt);
    }
    divLookup[t] = dMap;
  }

  const nAssets = tickers.length;
  const wSum = Object.values(rawWeights).reduce((a, b) => a + b, 0);
  const currentWMap: Record<string, number> = {};
  for (const t of tickers) currentWMap[t] = rawWeights[t] / wSum;

  const determineWeightsAt = (dayIdx: number): Record<string, number> => {
    if (strategy === 'equal_weight') {
      const out: Record<string, number> = {};
      for (const t of tickers) out[t] = 1.0 / nAssets;
      return out;
    }
    if (strategy === 'custom' && Object.keys(customWeights).length > 0) {
      const cw: Record<string, number> = {};
      let s = 0;
      for (const t of tickers) {
        cw[t] = Math.max(0.0, Number(customWeights[t] || 0.0));
        s += cw[t];
      }
      if (s > 0) {
        for (const t of tickers) cw[t] /= s;
        return cw;
      }
    }
    if (strategy === 'min_variance' || strategy === 'max_sharpe' || strategy === 'risk_parity') {
      const lookbackEnd = Math.max(2, dayIdx);
      const lookbackStart = Math.max(0, lookbackEnd - 252);
      if (lookbackEnd - lookbackStart >= 20) {
        const retsSub = tickers.map((t) => computeSimpleReturns(alignedClose[t].slice(lookbackStart, lookbackEnd + 1)));
        const covSub = computeCovarianceMatrix(retsSub, true);
        const muSub = retsSub.map((r) => mean(r) * TRADING_DAYS_PER_YEAR);
        const wVec =
          strategy === 'min_variance'
            ? solveMinVariance(covSub, 1.0)
            : strategy === 'max_sharpe'
            ? solveMaxSharpe(muSub, covSub, rfAnnualPct / 100.0, 1.0)
            : solveRiskParity(covSub, 1.0);
        const out: Record<string, number> = {};
        for (let i = 0; i < nAssets; i++) out[tickers[i]] = wVec[i];
        return out;
      }
    }
    return { ...currentWMap };
  };

  const startIdx =
    (strategy === 'min_variance' || strategy === 'max_sharpe' || strategy === 'risk_parity') && dates.length > 40 ? 20 : 0;
  const simDates = dates.slice(startIdx);

  let targetWeights = determineWeightsAt(startIdx);
  const costRate = txCostBps / 10000.0;

  let txCostsTotal = initialCapital * costRate;
  const netStart = initialCapital - txCostsTotal;
  const shares: Record<string, number> = {};
  for (const t of tickers) shares[t] = (netStart * targetWeights[t]) / alignedClose[t][startIdx];
  let cashDividendsHeld = 0.0;

  let benchShares = (initialCapital * (1.0 - costRate)) / alignedClose[benchmarkTicker][startIdx];
  let totalContributed = initialCapital;
  let rebalanceCount = 0;
  let turnoverSum = 0.0;
  let dividendsTotal = 0.0;

  const portValues = [initialCapital];
  const benchValues = [initialCapital];
  const investedSeries = [initialCapital];
  const portDailyRets: number[] = [];
  const benchDailyRets: number[] = [];

  for (let i = startIdx + 1; i < dates.length; i++) {
    const prevD = dates[i - 1];
    const currD = dates[i];
    const isNewMonth = prevD.slice(0, 7) !== currD.slice(0, 7);

    for (const t of tickers) {
      const dAmt = divLookup[t].get(currD) || 0.0;
      if (dAmt > 0 && shares[t] > 0) {
        const divCash = shares[t] * dAmt;
        dividendsTotal += divCash;
        if (reinvestDividends) {
          shares[t] += divCash / alignedClose[t][i];
        } else {
          cashDividendsHeld += divCash;
        }
      }
    }

    const bDiv = divLookup[benchmarkTicker].get(currD) || 0.0;
    if (bDiv > 0 && reinvestDividends) {
      benchShares += (benchShares * bDiv) / alignedClose[benchmarkTicker][i];
    }

    const prevPortVal = portValues[portValues.length - 1];
    const prevBenchVal = benchValues[benchValues.length - 1];
    const preFlowPortVal =
      tickers.reduce((acc, t) => acc + shares[t] * alignedClose[t][i], 0) + cashDividendsHeld;
    const preFlowBenchVal = benchShares * alignedClose[benchmarkTicker][i];

    if (prevPortVal > 0) portDailyRets.push(preFlowPortVal / prevPortVal - 1.0);
    if (prevBenchVal > 0) benchDailyRets.push(preFlowBenchVal / prevBenchVal - 1.0);

    const contribToday = recurringContrib > 0 && isNewMonth ? recurringContrib : 0.0;
    if (contribToday > 0) {
      totalContributed += contribToday;
      const cFee = contribToday * costRate;
      txCostsTotal += cFee;
      const netC = contribToday - cFee;
      for (const t of tickers) shares[t] += (netC * targetWeights[t]) / alignedClose[t][i];
      benchShares += netC / alignedClose[benchmarkTicker][i];
    }

    if (shouldRebalance(prevD, currD, rebalanceFreq)) {
      targetWeights = determineWeightsAt(i);
      const equityVal = tickers.reduce((acc, t) => acc + shares[t] * alignedClose[t][i], 0);
      if (equityVal > 0) {
        let dollarTraded = 0;
        for (const t of tickers) {
          const currPosVal = shares[t] * alignedClose[t][i];
          const tgtPosVal = equityVal * targetWeights[t];
          dollarTraded += Math.abs(tgtPosVal - currPosVal);
        }
        turnoverSum += 0.5 * (dollarTraded / equityVal);
        const rebalCost = dollarTraded * costRate;
        txCostsTotal += rebalCost;
        const netEquity = Math.max(0.0, equityVal - rebalCost);
        for (const t of tickers) shares[t] = (netEquity * targetWeights[t]) / alignedClose[t][i];
        rebalanceCount += 1;
      }
    }

    const endPortVal = tickers.reduce((acc, t) => acc + shares[t] * alignedClose[t][i], 0) + cashDividendsHeld;
    const endBenchVal = benchShares * alignedClose[benchmarkTicker][i];
    portValues.push(endPortVal);
    benchValues.push(endBenchVal);
    investedSeries.push(totalContributed);
  }

  const finalVal = portValues[portValues.length - 1];
  const benchFinal = benchValues[benchValues.length - 1];
  const cumRet = totalContributed > 0 ? ((finalVal - totalContributed) / totalContributed) * 100.0 : 0.0;
  const benchCumRet = totalContributed > 0 ? ((benchFinal - totalContributed) / totalContributed) * 100.0 : 0.0;

  const nDays = portDailyRets.length;
  const years = nDays / TRADING_DAYS_PER_YEAR;
  let twrFactor = 1.0;
  for (const r of portDailyRets) twrFactor *= 1.0 + r;
  let bTwrFactor = 1.0;
  for (const r of benchDailyRets) bTwrFactor *= 1.0 + r;

  const annRet = years > 0 && twrFactor > 0 ? (Math.pow(twrFactor, 1.0 / years) - 1.0) * 100.0 : 0.0;
  const benchAnnRet = years > 0 && bTwrFactor > 0 ? (Math.pow(bTwrFactor, 1.0 / years) - 1.0) * 100.0 : 0.0;

  const volPct = sampleStd(portDailyRets) * Math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0;
  const rfDec = rfAnnualPct / 100.0;
  const sharpe = volPct > 1e-9 ? (mean(portDailyRets) * TRADING_DAYS_PER_YEAR - rfDec) / (volPct / 100.0) : null;

  const portDd = computeDrawdownStats(simDates, portDailyRets);
  const benchDd = computeDrawdownStats(simDates, benchDailyRets);
  const annTurnover = years > 0 ? (turnoverSum / years) * 100.0 : 0.0;

  const curveFull = simDates.map((d, idx) => ({
    date: d,
    portfolioValue: roundTo(portValues[idx], 2),
    benchmarkValue: roundTo(benchValues[idx], 2),
    investedCapital: roundTo(investedSeries[idx], 2),
    drawdownPct: idx < portDd.series.length ? portDd.series[idx].drawdownPct : 0.0,
  }));
  const step = Math.max(1, Math.floor(curveFull.length / 260));
  const sampledCurve = curveFull.filter((_, i) => i % step === 0);
  if (sampledCurve[sampledCurve.length - 1].date !== curveFull[curveFull.length - 1].date) {
    sampledCurve.push(curveFull[curveFull.length - 1]);
  }

  const allocUsed: Record<string, number> = {};
  for (const t of tickers) allocUsed[t] = roundTo(targetWeights[t] * 100.0, 2);

  return {
    summary: {
      initialCapital: roundTo(initialCapital, 2),
      totalContributed: roundTo(totalContributed, 2),
      finalValue: roundTo(finalVal, 2),
      benchmarkFinalValue: roundTo(benchFinal, 2),
      cumulativeReturnPct: roundTo(cumRet, 2),
      benchmarkCumulativeReturnPct: roundTo(benchCumRet, 2),
      annualizedReturnPct: roundTo(annRet, 2),
      benchmarkAnnualizedReturnPct: roundTo(benchAnnRet, 2),
      volatilityPct: roundTo(volPct, 2),
      sharpeRatio: sharpe !== null ? roundTo(sharpe, 3) : null,
      maxDrawdownPct: portDd.maxDd ?? 0.0,
      benchmarkMaxDrawdownPct: benchDd.maxDd ?? 0.0,
      totalTransactionCosts: roundTo(txCostsTotal, 2),
      annualizedTurnoverPct: roundTo(annTurnover, 2),
      rebalanceCount,
      dividendsReinvestedTotal: roundTo(dividendsTotal, 2),
    },
    allocationsUsed: allocUsed,
    equityCurve: sampledCurve,
    disclosures: [
      'Hypothetical Backtest Disclosure: Results reflect hypothetical historical simulations of the selected allocations, not actual historical account execution.',
      'Survivorship Bias Disclosure: Backtesting current portfolio tickers backward selects securities that survived to the present day and excludes delisted/bankrupt companies.',
      'Look-Ahead Bias Prevention: Dynamic optimization strategies (Min-Variance, Max-Sharpe, Risk Parity) strictly use trailing historical returns observed prior to each rebalance date.',
    ],
    meta: {
      ...metaIn,
      tradingDaysAligned: simDates.length,
      startDate: simDates[0],
      endDate: simDates[simDates.length - 1],
      missingObservationsHandled: missingFilled,
    },
  };
}

// -------------------------------------------------------------
// Monte Carlo Simulation (Cholesky-correlated GBM)
// -------------------------------------------------------------
function createSeededRng(seed: number) {
  let state = (seed >>> 0) || 1;
  const nextUniform = () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296.0;
  };
  let spare: number | null = null;
  const nextGauss = (): number => {
    if (spare !== null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = nextUniform();
    let v = nextUniform();
    while (u <= 1e-12) u = nextUniform();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const z0 = mag * Math.cos(2.0 * Math.PI * v);
    spare = mag * Math.sin(2.0 * Math.PI * v);
    return z0;
  };
  return nextGauss;
}

function runMonteCarlo(payload: any) {
  const t0 = performance.now();
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const initialValue = Math.max(1.0, Number(payload.initialValue ?? 10000.0));
  const horizonYears = Math.max(1, Math.min(50, Math.trunc(Number(payload.horizonYears ?? 10))));
  let simulations = Math.trunc(Number(payload.simulations ?? 1000));
  if (![1000, 5000, 10000].includes(simulations)) simulations = Math.max(100, Math.min(10000, simulations));
  const monthlyContrib = Math.max(0.0, Number(payload.monthlyContribution ?? 0.0));
  const expRetOverride = payload.expectedReturnOverridePct;
  const volOverride = payload.volatilityOverridePct;
  const inflationPct = Number(payload.inflationRatePct ?? 2.5);
  const goalAmount = Math.max(0.0, Number(payload.goalAmount ?? initialValue * 2.0));
  const seed = Math.trunc(Number(payload.seed ?? 42));
  const adjustInflation = Boolean(payload.adjustForInflation);

  const { dates, assetReturns, weights } = buildPortfolioReturnSeries(holdings, seriesMap);
  let tickers = Object.keys(weights);
  let wVec: number[];
  let covAnn: number[][];
  let muVec: number[];
  let histPortMu: number;
  let histPortVol: number;

  if (tickers.length > 0 && dates.length >= 5) {
    const retMat = tickers.map((t) => assetReturns[t]);
    wVec = tickers.map((t) => weights[t]);
    covAnn = computeCovarianceMatrix(retMat, true);
    muVec = retMat.map((r) => mean(r) * TRADING_DAYS_PER_YEAR);
    histPortMu = wVec.reduce((acc, w, i) => acc + w * muVec[i], 0);
    const histPortVar = Math.max(1e-8, quadForm(wVec, covAnn));
    histPortVol = Math.sqrt(histPortVar);
  } else {
    tickers = ['PORTFOLIO'];
    wVec = [1.0];
    histPortMu = 0.08;
    histPortVol = 0.15;
    covAnn = [[histPortVol * histPortVol]];
    muVec = [histPortMu];
  }

  let targetMu = expRetOverride !== null && expRetOverride !== undefined ? Number(expRetOverride) / 100.0 : histPortMu;
  let targetVol = volOverride !== null && volOverride !== undefined ? Number(volOverride) / 100.0 : histPortVol;
  targetMu = Math.max(-0.5, Math.min(0.6, targetMu));
  targetVol = Math.max(0.0001, Math.min(1.0, targetVol));

  const scaleVol = histPortVol > 1e-8 ? targetVol / histPortVol : 1.0;
  const muShift = targetMu - histPortMu;
  const adjCovAnn = covAnn.map((row) => row.map((c) => c * scaleVol * scaleVol));
  const adjMuVec = muVec.map((m) => m + muShift);

  const LAnn = choleskyDecomposition(adjCovAnn);
  const nAssets = tickers.length;
  const stepsPerYear = simulations * horizonYears * nAssets <= 250000 ? 12 : 4;
  const totalSteps = horizonYears * stepsPerYear;
  const dt = 1.0 / stepsPerYear;
  const sqrtDt = Math.sqrt(dt);
  const stepContrib = monthlyContrib * (12.0 / stepsPerYear);
  const infStep = Math.pow(1.0 + inflationPct / 100.0, dt);

  const gauss = createSeededRng(seed);
  const assetDrifts = adjMuVec.map((mu, i) => (mu - 0.5 * adjCovAnn[i][i]) * dt);
  const LStep = LAnn.map((row, i) => row.slice(0, i + 1).map((v) => v * sqrtDt));

  const yearlyValues: number[][] = Array.from({ length: horizonYears + 1 }, () => []);
  const sampleCount = Math.min(15, simulations);
  const samplePathsRaw: number[][] = Array.from({ length: sampleCount }, () => []);

  const z = new Array(nAssets).fill(0);
  for (let simIdx = 0; simIdx < simulations; simIdx++) {
    let curTotal = initialValue;
    yearlyValues[0].push(curTotal);
    if (simIdx < sampleCount) samplePathsRaw[simIdx].push(roundTo(curTotal, 2));

    for (let step = 1; step <= totalSteps; step++) {
      for (let i = 0; i < nAssets; i++) z[i] = gauss();
      let newTotal = 0;
      for (let i = 0; i < nAssets; i++) {
        const rowL = LStep[i];
        let shock = 0;
        for (let j = 0; j <= i; j++) shock += rowL[j] * z[j];
        newTotal += curTotal * wVec[i] * Math.exp(assetDrifts[i] + shock);
      }
      curTotal = newTotal + stepContrib;
      if (adjustInflation) curTotal /= infStep;
      if (step % stepsPerYear === 0) {
        const yr = step / stepsPerYear;
        yearlyValues[yr].push(curTotal);
        if (simIdx < sampleCount) samplePathsRaw[simIdx].push(roundTo(curTotal, 2));
      }
    }
  }

  const fanChart = yearlyValues.map((vals, yr) => {
    const arr = [...vals].sort((a, b) => a - b);
    let contribs = initialValue + monthlyContrib * 12 * yr;
    if (adjustInflation && yr > 0) contribs /= Math.pow(1.0 + inflationPct / 100.0, yr);
    return {
      year: yr,
      label: yr === 0 ? 'Now' : `Yr ${yr}`,
      p5: roundTo(quantile(arr, 0.05), 2),
      p25: roundTo(quantile(arr, 0.25), 2),
      p50: roundTo(quantile(arr, 0.5), 2),
      p75: roundTo(quantile(arr, 0.75), 2),
      p95: roundTo(quantile(arr, 0.95), 2),
      contributions: roundTo(contribs, 2),
    };
  });

  const terminalSorted = [...yearlyValues[yearlyValues.length - 1]].sort((a, b) => a - b);
  const totalContributed = initialValue + monthlyContrib * 12 * horizonYears;
  const goalHits = terminalSorted.filter((v) => v >= goalAmount).length;
  const lossHits = terminalSorted.filter((v) => v < totalContributed).length;

  const samplePaths = Array.from({ length: horizonYears + 1 }, (_, yr) => {
    const row: Record<string, number> = { year: yr };
    for (let sI = 0; sI < sampleCount; sI++) row[`path${sI + 1}`] = samplePathsRaw[sI][yr];
    return row;
  });

  const loEdge = quantile(terminalSorted, 0.01);
  const hiEdge = quantile(terminalSorted, 0.99);
  const span = Math.max(100.0, hiEdge - loEdge);
  const nBins = 18;
  const binW = span / nBins;
  const histogram: any[] = [];
  for (let b = 0; b < nBins; b++) {
    const bLo = loEdge + b * binW;
    const bHi = bLo + binW;
    const cnt =
      b === 0
        ? terminalSorted.filter((v) => v < bHi).length
        : b === nBins - 1
        ? terminalSorted.filter((v) => v >= bLo).length
        : terminalSorted.filter((v) => v >= bLo && v < bHi).length;
    const mid = 0.5 * (bLo + bHi);
    const label = mid < 1_000_000 ? `$${Math.round(mid / 1000)}k` : `$${(mid / 1_000_000).toFixed(2)}M`;
    histogram.push({
      binLabel: label,
      count: cnt,
      pct: roundTo((cnt / simulations) * 100.0, 2),
      isLoss: mid < totalContributed,
    });
  }

  return {
    summary: {
      simulations,
      horizonYears,
      totalContributions: roundTo(totalContributed, 2),
      medianTerminalValue: roundTo(quantile(terminalSorted, 0.5), 2),
      meanTerminalValue: roundTo(terminalSorted.reduce((a, b) => a + b, 0) / simulations, 2),
      bestCaseValue: roundTo(terminalSorted[terminalSorted.length - 1], 2),
      worstCaseValue: roundTo(terminalSorted[0], 2),
      p5: roundTo(quantile(terminalSorted, 0.05), 2),
      p25: roundTo(quantile(terminalSorted, 0.25), 2),
      p50: roundTo(quantile(terminalSorted, 0.5), 2),
      p75: roundTo(quantile(terminalSorted, 0.75), 2),
      p95: roundTo(quantile(terminalSorted, 0.95), 2),
      goalProbabilityPct: roundTo((goalHits / simulations) * 100.0, 2),
      lossProbabilityPct: roundTo((lossHits / simulations) * 100.0, 2),
      assumedPortfolioReturnPct: roundTo(targetMu * 100.0, 2),
      assumedPortfolioVolatilityPct: roundTo(targetVol * 100.0, 2),
      correlationMethod: `Multi-asset Cholesky decomposition across ${nAssets} holdings (${stepsPerYear} steps/yr)`,
    },
    fanChart,
    samplePaths,
    histogram,
    disclaimer:
      'Hypothetical Simulation Disclaimer: Monte Carlo projections are statistical simulations based on geometric Brownian motion with historical or user-specified drift, volatility, and correlation assumptions. They do not predict or guarantee future market performance.',
    executionMs: roundTo(performance.now() - t0, 2),
  };
}

// -------------------------------------------------------------
// Scenario & Historical Crisis Stress Engine
// -------------------------------------------------------------
const PRESET_SCENARIOS: Record<
  string,
  {
    name: string;
    method: string;
    description: string;
    marketShockPct: number;
    sectorShocksPct: Record<string, number>;
  }
> = {
  broad_market_drop: {
    name: 'Broad Market Correction (-15%)',
    method: 'Beta-Implied Factor Shock',
    description: "Applies a -15% market shock scaled by each asset's historical OLS Beta relative to SPY.",
    marketShockPct: -15.0,
    sectorShocksPct: {},
  },
  tech_selloff: {
    name: 'Technology Sector Selloff (-20%)',
    method: 'Hypothetical Price Shock',
    description: 'Direct -20% price shock to Technology & Tech Growth holdings, with -4% spillover to Broad Market ETFs.',
    marketShockPct: 0.0,
    sectorShocksPct: { Technology: -20.0, 'Tech Growth ETF': -20.0, 'Broad Market ETF': -4.0 },
  },
  rate_hike: {
    name: 'Interest Rate Hike Shock (+150 bps)',
    method: 'Hypothetical Price Shock',
    description:
      'Illustrative equity valuation compression (-12% Technology/Growth, -8% Consumer Cyclical, +2% Financials, -6% Broad Equities).',
    marketShockPct: -6.0,
    sectorShocksPct: { Technology: -12.0, 'Tech Growth ETF': -12.0, 'Consumer Cyclical': -8.0, Financials: 2.0 },
  },
  rate_cut: {
    name: 'Interest Rate Cut Rally (-100 bps)',
    method: 'Hypothetical Price Shock',
    description: 'Illustrative duration-sensitive equity expansion (+12% Technology, +9% Consumer Cyclical, +7% Broad Market).',
    marketShockPct: 7.0,
    sectorShocksPct: { Technology: 12.0, 'Tech Growth ETF': 12.0, 'Consumer Cyclical': 9.0 },
  },
  recession_decline: {
    name: 'Recession Market Contraction (-25%)',
    method: 'Beta-Implied Factor Shock',
    description: 'Applies a -25% equity market contraction scaled by historical asset Betas to SPY.',
    marketShockPct: -25.0,
    sectorShocksPct: { 'Consumer Staples': -10.0, Healthcare: -12.0 },
  },
  volatility_spike: {
    name: 'Volatility Regime Spike (VIX > 40)',
    method: 'Beta-Implied Factor Shock',
    description: 'High-volatility deleveraging shock (-12% broad market factor scaled by asset Beta).',
    marketShockPct: -12.0,
    sectorShocksPct: {},
  },
};

const HISTORICAL_CRISES: Record<
  string,
  { name: string; startDate: string; endDate: string; description: string }
> = {
  gfc_2008: {
    name: '2008 Global Financial Crisis',
    startDate: '2007-10-09',
    endDate: '2009-03-09',
    description: 'Actual peak-to-trough market replay across the 2007-2009 financial crisis.',
  },
  covid_2020: {
    name: '2020 COVID-19 Market Crash',
    startDate: '2020-02-19',
    endDate: '2020-03-23',
    description: 'Actual peak-to-trough pandemic liquidity selloff (Feb-Mar 2020).',
  },
  downturn_2022: {
    name: '2022 Inflation & Rate Tightening Bear Market',
    startDate: '2022-01-03',
    endDate: '2022-10-12',
    description: 'Actual 2022 equity & duration drawdown during aggressive Federal Reserve tightening.',
  },
};

function runScenarioAnalysis(payload: any) {
  const holdings: any[] = payload.holdings || [];
  const seriesMap: Record<string, PriceBar[]> = payload.seriesMap || {};
  const benchmarkTicker = String(payload.benchmark || 'SPY').toUpperCase();
  const scenarioType = String(payload.scenarioType || 'preset').toLowerCase();
  const presetId = String(payload.presetId || 'broad_market_drop');
  const customShocks = payload.customShocks || {};
  const crisisId = String(payload.historicalCrisisId || 'covid_2020');

  const totalVal = holdings.reduce(
    (s, h) => s + Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0),
    0
  );
  if (holdings.length === 0 || totalVal <= 0) {
    return {
      scenarioName: 'No Active Holdings',
      methodClassification: 'Hypothetical Price Shock',
      description: 'Add positions to your portfolio to model stress scenarios.',
      methodologyNote: '',
      currentPortfolioValue: 0.0,
      projectedPortfolioValue: 0.0,
      dollarImpact: 0.0,
      percentImpact: 0.0,
      holdingsImpact: [],
      sectorImpact: [],
    };
  }

  if (scenarioType === 'historical') {
    const crisis = HISTORICAL_CRISES[crisisId] || HISTORICAL_CRISES.covid_2020;
    const startD = crisis.startDate;
    const endD = crisis.endDate;
    const holdingsImpact: any[] = [];
    const sectorAgg: Record<string, { current: number; projected: number }> = {};
    const unavailable: string[] = [];
    let projectedTotal = 0;

    for (const h of holdings) {
      const t = String(h.ticker || '').toUpperCase();
      const sec = h.sector || 'Other';
      const currVal = Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0);
      const bars = (seriesMap[t] || []).filter((b) => (b.date || '') >= startD && (b.date || '') <= endD);
      let pctChg = 0.0;
      let basis = '';
      if (bars.length >= 2) {
        const p0 = Number(bars[0].adjClose || bars[0].close || 0);
        const p1 = Number(bars[bars.length - 1].adjClose || bars[bars.length - 1].close || 0);
        pctChg = p0 > 0 ? (p1 / p0 - 1.0) * 100.0 : 0.0;
        basis = `Actual price return (${bars[0].date} -> ${bars[bars.length - 1].date})`;
      } else {
        unavailable.push(t);
        basis = `Unavailable during ${startD} to ${endD} (asset not yet listed; 0% assumed)`;
      }

      const projVal = Math.max(0.0, currVal * (1.0 + pctChg / 100.0));
      projectedTotal += projVal;
      const dChg = projVal - currVal;

      holdingsImpact.push({
        ticker: t,
        companyName: h.companyName || t,
        sector: sec,
        currentValue: roundTo(currVal, 2),
        projectedValue: roundTo(projVal, 2),
        dollarChange: roundTo(dChg, 2),
        shockAppliedPct: roundTo(pctChg, 2),
        betaUsed: null,
        basis,
      });

      if (!sectorAgg[sec]) sectorAgg[sec] = { current: 0.0, projected: 0.0 };
      sectorAgg[sec].current += currVal;
      sectorAgg[sec].projected += projVal;
    }

    const dollarImp = projectedTotal - totalVal;
    const pctImp = totalVal > 0 ? (dollarImp / totalVal) * 100.0 : 0.0;
    const sectorImpact = Object.entries(sectorAgg)
      .sort((a, b) => b[1].current - a[1].current)
      .map(([s, v]) => ({
        sector: s,
        currentValue: roundTo(v.current, 2),
        projectedValue: roundTo(v.projected, 2),
        dollarChange: roundTo(v.projected - v.current, 2),
        percentChange: v.current > 0 ? roundTo((v.projected / v.current - 1.0) * 100.0, 2) : 0.0,
      }));

    return {
      scenarioName: crisis.name,
      methodClassification: 'Historical Replay',
      description: crisis.description,
      methodologyNote: `Uses actual dividend- and split-adjusted closing prices from ${startD} to ${endD}. Securities not publicly traded during that historical period are explicitly flagged as unavailable.`,
      currentPortfolioValue: roundTo(totalVal, 2),
      projectedPortfolioValue: roundTo(projectedTotal, 2),
      dollarImpact: roundTo(dollarImp, 2),
      percentImpact: roundTo(pctImp, 2),
      holdingsImpact,
      sectorImpact,
      unavailableTickers: unavailable,
      crisisPeriod: { startDate: startD, endDate: endD },
    };
  }

  const betas: Record<string, number | undefined> = {};
  const benchBars = seriesMap[benchmarkTicker] || [];
  if (benchBars.length >= 10) {
    for (const h of holdings) {
      const t = String(h.ticker || '').toUpperCase();
      if (t === benchmarkTicker) {
        betas[t] = 1.0;
        continue;
      }
      if (seriesMap[t] && seriesMap[t].length >= 10) {
        const { dates, aligned } = alignPriceSeries(seriesMap, [t, benchmarkTicker], true);
        if (dates.length >= 10) {
          const rt = computeSimpleReturns(aligned[t]);
          const rb = computeSimpleReturns(aligned[benchmarkTicker]);
          const vb = sampleVariance(rb);
          betas[t] = vb > 1e-12 ? covariance(rt, rb) / vb : 1.0;
        }
      }
    }
  }

  let scenarioName = '';
  let methodClass = '';
  let description = '';
  let marketShock = 0.0;
  let sectorShocks: Record<string, number> = {};
  let tickerShocks: Record<string, number> = {};

  if (scenarioType === 'preset') {
    const preset = PRESET_SCENARIOS[presetId] || PRESET_SCENARIOS.broad_market_drop;
    scenarioName = preset.name;
    methodClass = preset.method;
    description = preset.description;
    marketShock = preset.marketShockPct;
    sectorShocks = { ...preset.sectorShocksPct };
  } else {
    scenarioName = 'Custom Multi-Factor Shock';
    marketShock = Number(customShocks.marketShockPct || 0.0);
    for (const [k, v] of Object.entries(customShocks.sectorShocksPct || {})) sectorShocks[k] = Number(v);
    for (const [k, v] of Object.entries(customShocks.tickerShocksPct || {})) tickerShocks[k.toUpperCase()] = Number(v);
    methodClass =
      marketShock !== 0.0 && Object.keys(tickerShocks).length === 0
        ? 'Beta-Implied Factor Shock'
        : 'Hypothetical Price Shock';
    description = 'User-defined custom stress shock across individual assets, sectors, and/or broad market factor.';
  }

  const holdingsImpact: any[] = [];
  const sectorAgg: Record<string, { current: number; projected: number }> = {};
  let projectedTotal = 0;

  for (const h of holdings) {
    const t = String(h.ticker || '').toUpperCase();
    const sec = h.sector || 'Other';
    const currVal = Number(h.shares || 0) * Number(h.currentPrice ?? h.purchasePrice ?? 0);
    const bVal = betas[t];

    let shockPct = 0;
    let basis = '';
    if (tickerShocks[t] !== undefined) {
      shockPct = tickerShocks[t];
      basis = 'Direct ticker hypothetical shock';
    } else if (sectorShocks[sec] !== undefined) {
      shockPct = sectorShocks[sec];
      basis = `Direct sector shock (${sec})`;
    } else if (marketShock !== 0.0 && bVal !== undefined) {
      shockPct = marketShock * bVal;
      const signM = marketShock >= 0 ? `+${marketShock.toFixed(1)}` : marketShock.toFixed(1);
      basis = `Beta-implied (${bVal.toFixed(2)} × ${signM}% market)`;
    } else {
      shockPct = marketShock;
      basis = 'Uniform hypothetical market shock';
    }

    const projVal = Math.max(0.0, currVal * (1.0 + shockPct / 100.0));
    projectedTotal += projVal;
    const dChg = projVal - currVal;

    holdingsImpact.push({
      ticker: t,
      companyName: h.companyName || t,
      sector: sec,
      currentValue: roundTo(currVal, 2),
      projectedValue: roundTo(projVal, 2),
      dollarChange: roundTo(dChg, 2),
      shockAppliedPct: roundTo(shockPct, 2),
      betaUsed: bVal !== undefined ? roundTo(bVal, 3) : null,
      basis,
    });

    if (!sectorAgg[sec]) sectorAgg[sec] = { current: 0.0, projected: 0.0 };
    sectorAgg[sec].current += currVal;
    sectorAgg[sec].projected += projVal;
  }

  const dollarImp = projectedTotal - totalVal;
  const pctImp = totalVal > 0 ? (dollarImp / totalVal) * 100.0 : 0.0;
  const sectorImpact = Object.entries(sectorAgg)
    .sort((a, b) => b[1].current - a[1].current)
    .map(([s, v]) => ({
      sector: s,
      currentValue: roundTo(v.current, 2),
      projectedValue: roundTo(v.projected, 2),
      dollarChange: roundTo(v.projected - v.current, 2),
      percentChange: v.current > 0 ? roundTo((v.projected / v.current - 1.0) * 100.0, 2) : 0.0,
    }));

  return {
    scenarioName,
    methodClassification: methodClass,
    description,
    methodologyNote:
      "Hypothetical Price Shocks apply user/scenario percentage overrides directly. Beta-Implied Factor Shocks multiply the broad market shock by each holding's empirical OLS Beta to SPY.",
    currentPortfolioValue: roundTo(totalVal, 2),
    projectedPortfolioValue: roundTo(projectedTotal, 2),
    dollarImpact: roundTo(dollarImp, 2),
    percentImpact: roundTo(pctImp, 2),
    holdingsImpact,
    sectorImpact,
  };
}

export function executeTsQuantTask<T = any>(task: QuantTask, payload: Record<string, unknown>): T {
  switch (task) {
    case 'performance':
      return analyzePortfolioPerformance(payload) as T;
    case 'risk':
      return analyzePortfolioRisk(payload) as T;
    case 'benchmark':
      return analyzeBenchmarkComparison(payload) as T;
    case 'diversification':
      return analyzeDiversification(payload) as T;
    case 'optimize':
      return optimizePortfolio(payload) as T;
    case 'backtest':
      return runHistoricalBacktest(payload) as T;
    case 'monte_carlo':
      return runMonteCarlo(payload) as T;
    case 'scenario':
      return runScenarioAnalysis(payload) as T;
    default:
      throw new Error(`Unknown quantitative task: ${String(task)}`);
  }
}
