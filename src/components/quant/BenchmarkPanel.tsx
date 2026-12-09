import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AnalysisPeriod, BenchmarkComparisonResponse, Portfolio } from '../../types';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BenchmarkSelector,
  DataMetaBanner,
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

export const BenchmarkPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [period, setPeriod] = useState<AnalysisPeriod>('1Y');
  const [benchmark, setBenchmark] = useState<string>('SPY');
  const [data, setData] = useState<BenchmarkComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBenchmarkComparison(portfolio.id, period, benchmark);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to compute benchmark comparison.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [portfolio.id, portfolio.holdings.length, portfolio.updatedAt, period, benchmark]);

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Benchmark Comparison"
        description="Add positions to compare cumulative growth, relative drawdown, rolling Beta/Alpha, and capture ratios against major market indices."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Benchmark Performance & Rolling Attribution</h2>
          <p className="text-xs text-slate-400">
            Aligned trading-day comparison against investable ETF proxies (SPY, QQQ, DIA, IWM, VTI) or any custom ticker
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <PeriodSelector value={period} onChange={setPeriod} />
          <BenchmarkSelector value={benchmark} onChange={setBenchmark} />
        </div>
      </div>

      {loading ? (
        <QuantLoadingState message={`Aligning trading dates & comparing against ${benchmark}...`} />
      ) : error ? (
        <QuantErrorState error={error} onRetry={load} />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Portfolio vs Benchmark Return"
              value={`${fmtPct(data.metrics.portfolioCumulativePct)} vs ${fmtPct(data.metrics.benchmarkCumulativePct)}`}
              tone={data.metrics.excessReturnPct >= 0 ? 'positive' : 'negative'}
              sublabel={`Excess Active Return: ${fmtPct(data.metrics.excessReturnPct)}`}
              tooltip="Total cumulative return of portfolio compared to benchmark over identically aligned trading dates."
            />
            <QuantMetricTile
              label="CAGR Comparison"
              value={`${fmtPct(data.metrics.portfolioCagrPct)} vs ${fmtPct(data.metrics.benchmarkCagrPct)}`}
              sublabel={`Sharpe: ${fmtNum(data.metrics.portfolioSharpe)} vs ${fmtNum(data.metrics.benchmarkSharpe)}`}
              tooltip="Annualized compound growth rates and risk-adjusted Sharpe ratios over the aligned horizon."
            />
            <QuantMetricTile
              label="Relative Volatility & Beta"
              value={`${fmtNum(data.metrics.relativeVolRatio)}x Vol  /  ${fmtNum(data.metrics.beta)} β`}
              sublabel={`Port Vol: ${fmtPct(data.metrics.portfolioVolPct, false)} | ${data.benchmark.ticker}: ${fmtPct(data.metrics.benchmarkVolPct, false)}`}
              tooltip="Relative Volatility = Portfolio Vol / Benchmark Vol. Values > 1.0 indicate higher total volatility than the index."
            />
            <QuantMetricTile
              label="Alpha, Tracking Error & IR"
              value={`${fmtPct(data.metrics.jensensAlphaPct)} α  /  ${fmtNum(data.metrics.informationRatio)} IR`}
              tone={(data.metrics.jensensAlphaPct ?? 0) >= 0 ? 'positive' : 'negative'}
              sublabel={`Tracking Error: ${fmtPct(data.metrics.trackingErrorPct, false)} | Corr: ${fmtNum(data.metrics.correlation)}`}
              tooltip="Annualized Jensen's Alpha and Information Ratio (Active Return / Tracking Error)."
            />
            <QuantMetricTile
              label="Up / Down Capture Ratios"
              value={`${fmtNum(data.metrics.upCapturePct, 1)}% / ${fmtNum(data.metrics.downCapturePct, 1)}%`}
              sublabel="Up-market vs down-market participation"
              tooltip="Up Capture > 100% means outperforming during index up days; Down Capture < 100% indicates downside cushioning."
            />
            <QuantMetricTile
              label="Max Drawdown Comparison"
              value={`${fmtPct(data.metrics.portfolioMaxDrawdownPct)} vs ${fmtPct(data.metrics.benchmarkMaxDrawdownPct)}`}
              tone="negative"
              sublabel={`Portfolio vs ${data.benchmark.ticker} peak-to-trough`}
            />
          </div>

          {/* Normalized Performance Chart */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-white">
                Normalized Cumulative Growth: Portfolio vs {data.benchmark.name} (Base = 100)
              </h3>
            </div>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={30} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} domain={['auto', 'auto']} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="portfolioIndexed" name="Portfolio" stroke="#3b82f6" strokeWidth={2.2} dot={false} />
                  <Line type="monotone" dataKey="benchmarkIndexed" name={data.benchmark.ticker} stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 4" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Rolling Beta/Alpha & Relative Drawdown Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Rolling Beta & Annualized Tracking Error</h3>
                <span className="text-[11px] font-mono text-slate-400">63-Day Trailing Window</span>
              </div>
              <div className="h-64">
                {data.rollingSeries.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    Select 3M or longer period for rolling 63-day sensitivity curves.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.rollingSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={25} />
                      <YAxis yAxisId="left" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                      <Tooltip contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line yAxisId="left" type="monotone" dataKey="rollingBeta" name="Rolling Beta" stroke="#3b82f6" strokeWidth={2} dot={false} />
                      <Line yAxisId="right" type="monotone" dataKey="rollingTrackingErrorPct" name="Tracking Error %" stroke="#f59e0b" strokeWidth={1.8} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Benchmark-Relative Drawdown Spread (%)</h3>
                <span className="text-[11px] font-mono text-slate-400">Port DD − {data.benchmark.ticker} DD</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={25} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Area type="monotone" dataKey="portfolioDrawdownPct" name="Portfolio DD%" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.15} strokeWidth={1.8} />
                    <Area type="monotone" dataKey="benchmarkDrawdownPct" name={`${data.benchmark.ticker} DD%`} stroke="#94a3b8" fill="#94a3b8" fillOpacity={0.08} strokeWidth={1.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <MethodologyBox
            summary="Portfolio and benchmark price series are strictly aligned on common US market trading days using Adjusted Close total-return prices."
            bullets={[
              'Investable ETF proxies (SPY, QQQ, DIA, IWM, VTI) include dividend reinvestment impact via Adjusted Close.',
              'Portfolio returns reflect constant current holding weights rebalanced daily across the selected lookback period.',
            ]}
          />
        </>
      ) : null}
    </div>
  );
};
