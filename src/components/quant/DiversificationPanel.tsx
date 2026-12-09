import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AnalysisPeriod, DiversificationAnalysisResponse, Portfolio } from '../../types';
import {
  Bar,
  BarChart,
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
  DataMetaBanner,
  fmtNum,
  fmtPct,
  PeriodSelector,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
  QuantMetricTile,
} from './QuantShared';

function corrCellColor(val: number): string {
  if (val >= 0.999) return 'bg-blue-600/35 text-white';
  if (val >= 0.7) return 'bg-rose-500/30 text-rose-200';
  if (val >= 0.35) return 'bg-amber-500/20 text-amber-200';
  if (val >= 0) return 'bg-white/[0.04] text-slate-300';
  return 'bg-emerald-500/25 text-emerald-200';
}

const LINE_COLORS = ['#3b82f6', '#10b981', '#f59e0b'];

export const DiversificationPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [period, setPeriod] = useState<AnalysisPeriod>('1Y');
  const [matrixMode, setMatrixMode] = useState<'correlation' | 'covariance'>('correlation');
  const [data, setData] = useState<DiversificationAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!portfolio || portfolio.holdings.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDiversificationAnalysis(portfolio.id, period);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to compute correlation matrix.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [portfolio.id, portfolio.holdings.length, portfolio.updatedAt, period]);

  if (portfolio.holdings.length < 2) {
    return (
      <QuantEmptyState
        title="Need At Least 2 Holdings for Correlation & Diversification Analysis"
        description="Pairwise correlation matrices, covariance matrices, and Marginal/Component Risk Contributions require at least two securities. Add another position to unlock cross-asset diversification analytics."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  // Merge rolling correlation curves by date
  const rollingMerged = (() => {
    if (!data?.rollingCorrelations?.length) return [];
    const dateMap = new Map<string, Record<string, string | number>>();
    data.rollingCorrelations.forEach((rc) => {
      rc.series.forEach((pt) => {
        const row = dateMap.get(pt.date) || { date: pt.date };
        row[rc.pair] = pt.correlation;
        dateMap.set(pt.date, row);
      });
    });
    return Array.from(dateMap.values());
  })();

  return (
    <div className="space-y-5">
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Asset Correlation, Covariance & Risk Budgeting</h2>
          <p className="text-xs text-slate-400">
            Pairwise correlations, annualized covariance matrix, and Euler Marginal/Component Risk Contributions (MCR/CCR)
          </p>
        </div>
        <PeriodSelector value={period} onChange={setPeriod} />
      </div>

      {loading ? (
        <QuantLoadingState message="Computing pairwise return correlations & risk decomposition..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={load} />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          {/* Summary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Diversification Benefit"
              value={fmtPct(data.summary.diversificationBenefitPct, false, 1)}
              tone="positive"
              sublabel={`Vol reduced from ${fmtPct(data.summary.weightedAvgVolatilityPct, false)} to ${fmtPct(data.summary.portfolioVolatilityPct, false)}`}
              tooltip="Percentage reduction in portfolio volatility achieved by imperfect asset correlation relative to the weighted average of standalone volatilities."
            />
            <QuantMetricTile
              label="Diversification Ratio"
              value={`${fmtNum(data.summary.diversificationRatio)}x`}
              tone="accent"
              sublabel="Weighted standalone vol / Portfolio vol"
              tooltip="Ratio > 1.0 indicates multi-asset diversification dampening aggregate variance."
            />
            <QuantMetricTile
              label="Avg Pairwise Correlation"
              value={fmtNum(data.summary.averagePairwiseCorrelation, 3)}
              sublabel={data.tickers.length > 1 ? `Across ${(data.tickers.length * (data.tickers.length - 1)) / 2} asset pairs` : 'Single asset'}
              tooltip="Mean Pearson correlation across all unique pairs of daily asset returns."
            />
            <QuantMetricTile
              label="Highly Correlated Pairs (|r| ≥ 0.70)"
              value={String(data.summary.highlyCorrelatedPairs.length)}
              tone={data.summary.highlyCorrelatedPairs.length > 0 ? 'negative' : 'positive'}
              sublabel={
                data.summary.highlyCorrelatedPairs.length > 0
                  ? data.summary.highlyCorrelatedPairs.slice(0, 2).map((p) => `${p.pair} (${p.correlation})`).join(', ')
                  : 'No redundant high-correlation clusters'
              }
            />
          </div>

          {/* Interactive Heatmap Matrix */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {matrixMode === 'correlation' ? 'Pairwise Return Correlation Heatmap (ρ)' : 'Annualized Covariance Matrix (Σ)'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Red cells (ρ ≥ 0.70) indicate assets moving together closely; green/low cells cushion portfolio swings.
                </p>
              </div>
              <div className="inline-flex bg-[#0a0a0b] border border-white/10 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setMatrixMode('correlation')}
                  className={`px-3 py-1 text-xs rounded-md cursor-pointer ${matrixMode === 'correlation' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
                >
                  Correlation
                </button>
                <button
                  type="button"
                  onClick={() => setMatrixMode('covariance')}
                  className={`px-3 py-1 text-xs rounded-md cursor-pointer ${matrixMode === 'covariance' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}
                >
                  Covariance
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse font-mono text-xs tabular-nums">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-slate-400 font-medium border-b border-white/10">Asset</th>
                    {data.tickers.map((t) => (
                      <th key={t} className="p-2 text-slate-200 font-semibold border-b border-white/10">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.tickers.map((rowTicker, i) => (
                    <tr key={rowTicker}>
                      <td className="p-2 text-left font-bold text-slate-200 border-b border-white/5">{rowTicker}</td>
                      {data.tickers.map((_, j) => {
                        const val =
                          matrixMode === 'correlation'
                            ? data.correlationMatrix[i]?.[j] ?? 0
                            : data.covarianceMatrixAnnualized[i]?.[j] ?? 0;
                        const cellCls = matrixMode === 'correlation' ? corrCellColor(val) : 'bg-white/[0.03] text-slate-300';
                        return (
                          <td key={j} className={`p-2 border border-white/5 ${cellCls}`}>
                            {matrixMode === 'correlation' ? val.toFixed(2) : val.toFixed(4)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Risk Contribution & Rolling Correlations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Capital Weight (%) vs. Risk Contribution (%)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.riskContributions}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="ticker" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="weightPct" name="Capital Weight %" fill="#64748b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="riskContributionPct" name="Risk Contribution (PRC)%" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Rolling 63-Day Pairwise Correlations</h3>
              <div className="h-64">
                {rollingMerged.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    Add ≥2 holdings with at least 65 overlapping trading days to plot rolling correlation regimes.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={rollingMerged}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={25} />
                      <YAxis domain={[-1, 1]} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      {data.rollingCorrelations.map((rc, idx) => (
                        <Line
                          key={rc.pair}
                          type="monotone"
                          dataKey={rc.pair}
                          stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                          strokeWidth={2}
                          dot={false}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* MCR / CCR Risk Budget Table + Educational Note */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Marginal & Component Contributions to Portfolio Volatility</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Ticker</th>
                    <th className="py-2 px-3 text-right font-medium">Weight %</th>
                    <th className="py-2 px-3 text-right font-medium">Standalone Vol %</th>
                    <th className="py-2 px-3 text-right font-medium">Marginal Risk (MCR)</th>
                    <th className="py-2 px-3 text-right font-medium">Component Risk (CCR)</th>
                    <th className="py-2 pl-3 text-right font-medium">Share of Total Risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.riskContributions.map((r) => (
                    <tr key={r.ticker} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-3 font-bold text-white">{r.ticker}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{r.weightPct.toFixed(2)}%</td>
                      <td className="py-2 px-3 text-right text-slate-300">{r.standaloneVolPct.toFixed(2)}%</td>
                      <td className="py-2 px-3 text-right text-slate-300">{r.marginalRiskPct.toFixed(2)}%</td>
                      <td className="py-2 px-3 text-right text-slate-200">{r.componentRiskPct.toFixed(2)}%</td>
                      <td className="py-2 pl-3 text-right font-semibold text-blue-400">{r.riskContributionPct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-blue-950/20 border border-blue-500/20 rounded-xl p-4 text-xs text-slate-300 leading-relaxed">
              <strong className="text-blue-300 block mb-1">Why Owning Many Stocks ≠ True Diversification</strong>
              {data.education}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
