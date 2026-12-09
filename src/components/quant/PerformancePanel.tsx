import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AnalysisPeriod, Portfolio, QuantPerformanceResponse } from '../../types';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DataMetaBanner,
  fmtMoney,
  fmtNum,
  fmtPct,
  MethodologyBox,
  PeriodSelector,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
  QuantMetricTile,
} from './QuantShared';

export const PerformancePanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [period, setPeriod] = useState<AnalysisPeriod>('1Y');
  const [data, setData] = useState<QuantPerformanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getQuantPerformance(portfolio.id, period);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to calculate portfolio performance.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [portfolio.id, portfolio.holdings.length, portfolio.updatedAt, period]);

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Performance Attribution"
        description="Add stock or ETF holdings to compute cumulative returns, CAGR, Time-Weighted Return (TWR), HHI concentration, and asset attribution."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white tracking-tight">Quantitative Performance & Concentration Analytics</h2>
          <p className="text-xs text-slate-400">
            Deterministic TWR, XIRR money-weighted return, CAGR, dividend income, and HHI concentration computed in Python
          </p>
        </div>
        <PeriodSelector value={period} onChange={setPeriod} />
      </div>

      {loading ? (
        <QuantLoadingState message="Computing historical returns, TWR, XIRR & attribution..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={load} />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Cumulative Period Return"
              value={fmtPct(data.summary.cumulativeReturnPct)}
              tone={(data.summary.cumulativeReturnPct ?? 0) >= 0 ? 'positive' : 'negative'}
              sublabel={`TWR: ${fmtPct(data.summary.timeWeightedReturnPct)}`}
              tooltip="Geometric compounded return across the selected historical window at current portfolio weights."
              classification="Historical"
            />
            <QuantMetricTile
              label="Annualized Return / CAGR"
              value={fmtPct(data.summary.cagrPct)}
              tone={(data.summary.cagrPct ?? 0) >= 0 ? 'positive' : 'negative'}
              sublabel={`Daily: ${fmtPct(data.summary.dailyReturnPct)} | 21D: ${fmtPct(data.summary.monthlyReturnPct)}`}
              tooltip="Compound Annual Growth Rate: ((Ending Index / Beginning Index)^(252 / N)) - 1."
              classification="Historical"
            />
            <QuantMetricTile
              label="Money-Weighted Return (XIRR)"
              value={data.summary.moneyWeightedReturnPct !== null ? fmtPct(data.summary.moneyWeightedReturnPct) : 'Insufficient Flows'}
              tone={data.summary.moneyWeightedReturnPct !== null && data.summary.moneyWeightedReturnPct >= 0 ? 'positive' : 'neutral'}
              sublabel={data.summary.mwrStatus}
              tooltip="Internal Rate of Return (XIRR) solving NPV=0 across dated cash deposits, withdrawals, purchases, sales, and dividends."
              classification="Ledger"
            />
            <QuantMetricTile
              label="Unrealized Gain / Loss"
              value={fmtMoney(data.summary.unrealizedGainLoss)}
              tone={data.summary.unrealizedGainLoss >= 0 ? 'positive' : 'negative'}
              sublabel={`${fmtPct(data.summary.unrealizedGainLossPct)} on cost basis ${fmtMoney(data.summary.totalCost)}`}
              tooltip="Current market valuation minus aggregate cost basis across active positions."
            />

            <QuantMetricTile
              label="Herfindahl-Hirschman Index (HHI)"
              value={`${Math.round(data.summary.hhi).toLocaleString()} / 10,000`}
              tone={data.summary.concentrationLabel === 'High' ? 'negative' : data.summary.concentrationLabel === 'Moderate' ? 'accent' : 'positive'}
              sublabel={`${data.summary.concentrationLabel} concentration • Effective holdings: ${fmtNum(data.summary.effectiveHoldings, 1)}`}
              tooltip="Sum of squared portfolio weights × 10,000. Below 1,500 = diversified; 1,500–2,500 = moderate; > 2,500 = concentrated. 10,000/HHI equals effective equal-weighted holdings."
            />
            <QuantMetricTile
              label="Top Holding / Top-3 Share"
              value={`${fmtPct(data.summary.topHoldingWeightPct, false, 1)} / ${fmtPct(data.summary.top3ConcentrationPct, false, 1)}`}
              sublabel="Single-name & top-3 concentration weight"
              tooltip="Share of portfolio capital concentrated in the largest individual position and top three positions combined."
            />
            <QuantMetricTile
              label="Est. Dividend Yield"
              value={fmtPct(data.summary.portfolioDividendYieldPct, false)}
              tone="accent"
              sublabel={`Est. Annual Income: ${fmtMoney(data.summary.estimatedAnnualDividendIncome)}`}
              tooltip="Weighted trailing 12-month dividend yield from actual corporate dividend distributions."
              classification="TTM"
            />
            <QuantMetricTile
              label="Total Portfolio Valuation"
              value={fmtMoney(data.summary.totalValue)}
              sublabel={`${data.assets.length} active securities across ${data.sectorAllocation.length} sectors`}
            />
          </div>

          {/* Cumulative Portfolio Return & Monthly Returns Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Cumulative Indexed Growth (Base = 100)</h3>
                <span className="text-[11px] font-mono text-slate-400">Adjusted Close Total Return</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.returnSeries}>
                    <defs>
                      <linearGradient id="perfGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={30} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} domain={['auto', 'auto']} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [typeof val === 'number' ? val.toFixed(2) : String(val ?? ''), 'Portfolio Index']}
                    />
                    <Area type="monotone" dataKey="portfolioIndex" stroke="#3b82f6" strokeWidth={2} fill="url(#perfGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Monthly Returns (%)</h3>
                <span className="text-[11px] font-mono text-slate-400">Calendar Month Compounding</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthlyReturns.slice(-24)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={12} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [typeof val === 'number' ? `${val.toFixed(2)}%` : String(val ?? ''), 'Monthly Return']}
                    />
                    <Bar dataKey="returnPct" radius={[4, 4, 0, 0]}>
                      {data.monthlyReturns.slice(-24).map((entry, idx) => (
                        <Cell key={idx} fill={entry.returnPct >= 0 ? '#10b981' : '#f43f5e'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Asset Attribution Table */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-white mb-3">Individual Asset Attribution & Concentration</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Ticker</th>
                    <th className="py-2 px-3 font-medium">Sector</th>
                    <th className="py-2 px-3 font-medium text-right">Weight</th>
                    <th className="py-2 px-3 font-medium text-right">Market Value</th>
                    <th className="py-2 px-3 font-medium text-right">Unrealized P&L</th>
                    <th className="py-2 px-3 font-medium text-right">Period Return</th>
                    <th className="py-2 px-3 font-medium text-right">Ann. Vol</th>
                    <th className="py-2 px-3 font-medium text-right">Div Yield</th>
                    <th className="py-2 pl-3 font-medium text-right">Contribution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs font-mono tabular-nums">
                  {data.assets.map((a) => (
                    <tr key={a.ticker} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-white">{a.ticker}</div>
                        <div className="text-[11px] font-sans text-slate-500 truncate max-w-[140px]">{a.companyName}</div>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-400">{a.sector}</td>
                      <td className="py-2.5 px-3 text-right text-slate-200">{a.weightPct.toFixed(2)}%</td>
                      <td className="py-2.5 px-3 text-right text-slate-200">{fmtMoney(a.marketValue)}</td>
                      <td className={`py-2.5 px-3 text-right ${a.unrealizedGainLoss >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtMoney(a.unrealizedGainLoss)} ({fmtPct(a.unrealizedReturnPct)})
                      </td>
                      <td className={`py-2.5 px-3 text-right ${(a.periodReturnPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtPct(a.periodReturnPct)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">{fmtPct(a.annualizedVolatilityPct, false)}</td>
                      <td className="py-2.5 px-3 text-right text-blue-400">{a.dividendYieldPct.toFixed(2)}%</td>
                      <td className={`py-2.5 pl-3 text-right font-semibold ${(a.contributionToReturnPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtPct(a.contributionToReturnPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <MethodologyBox
            summary={data.methodology.summary}
            bullets={[...data.methodology.assumptions, ...data.methodology.limitations]}
          />
        </>
      ) : null}
    </div>
  );
};
