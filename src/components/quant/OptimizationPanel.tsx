import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AnalysisPeriod, Portfolio, PortfolioOptimizationResponse } from '../../types';
import {
  CartesianGrid,
  Legend,
  Line,
  ComposedChart,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DataMetaBanner,
  MethodologyBox,
  PeriodSelector,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
} from './QuantShared';

export const OptimizationPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const holdingCount = portfolio.holdings.length;
  const minFeasibleCap = holdingCount > 0 ? Math.min(100, Math.ceil(100 / holdingCount)) : 15;
  const initialCap = holdingCount === 2 ? 75 : Math.max(40, minFeasibleCap);

  const [period, setPeriod] = useState<AnalysisPeriod>('3Y');
  const [maxWeightPct, setMaxWeightPct] = useState<number>(initialCap);
  const [data, setData] = useState<PortfolioOptimizationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (holdingCount === 2 && maxWeightPct <= 50) {
      setMaxWeightPct(75);
    } else if (holdingCount > 0 && maxWeightPct < minFeasibleCap) {
      setMaxWeightPct(minFeasibleCap);
    }
  }, [holdingCount, minFeasibleCap]);

  const effectiveMaxWeight = Math.max(maxWeightPct, minFeasibleCap);

  const load = async () => {
    if (!portfolio || portfolio.holdings.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPortfolioOptimization(portfolio.id, period, effectiveMaxWeight);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Optimization failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [portfolio.id, portfolio.holdings.length, portfolio.updatedAt, period, effectiveMaxWeight]);

  if (portfolio.holdings.length < 2) {
    return (
      <QuantEmptyState
        title="Need At Least 2 Holdings for MPT Optimization"
        description="Modern Portfolio Theory optimization solves multi-asset covariance trade-offs across two or more securities. Add another asset to construct the efficient frontier."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  const strategies = data ? [data.current, data.minVariance, data.maxSharpe, data.equalWeight, data.riskParity] : [];

  return (
    <div className="space-y-5">
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-white">Modern Portfolio Theory & Quantitative Optimization</h2>
          <p className="text-xs text-slate-400">
            Hypothetical long-only Efficient Frontier, Min-Variance, Max-Sharpe, Equal-Weight, and Risk Parity allocations (read-only modeling)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <PeriodSelector value={period} onChange={setPeriod} />
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400">Max Asset Cap:</span>
            <input
              type="range"
              min={minFeasibleCap}
              max={100}
              step={5}
              value={effectiveMaxWeight}
              onChange={(e) => setMaxWeightPct(Number(e.target.value))}
              className="w-24 accent-blue-500 cursor-pointer"
            />
            <span className="text-xs font-mono text-white w-9">{effectiveMaxWeight}%</span>
          </div>
        </div>
      </div>

      {loading ? (
        <QuantLoadingState message="Solving quadratic Efficient Frontier & Risk Parity convex objectives..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={load} />
      ) : data && data.tickers.length < 2 ? (
        <QuantEmptyState
          title="Insufficient Overlapping Market History for Optimization"
          description="At least 2 holdings with overlapping daily trading history are required to solve the covariance matrix and Efficient Frontier."
          onAddHolding={onAddHolding}
          onLoadStarterPortfolio={onLoadStarterPortfolio}
          loadingStarter={loadingStarter}
          onBackToOverview={onBackToOverview}
        />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          {/* Strategy Comparison Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {strategies.map((s) => (
              <div key={s.name} className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-white">{s.name}</div>
                <div className="space-y-1 font-mono tabular-nums text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Exp. Return</span>
                    <span className="text-emerald-400 font-semibold">{s.expectedReturnPct.toFixed(2)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Ann. Vol</span>
                    <span className="text-slate-200">{s.volatilityPct.toFixed(2)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Sharpe</span>
                    <span className="text-blue-400 font-bold">{s.sharpeRatio.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Efficient Frontier Scatter + Curve */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-white">Efficient Frontier (Annualized Volatility vs. Expected Return)</h3>
              <span className="text-[11px] font-mono text-slate-400">
                Constraints: Long-Only (w ≥ 0), Cap ≤ {data.constraints.maxWeightPct}%
              </span>
            </div>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.efficientFrontier}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis
                    type="number"
                    dataKey="volatilityPct"
                    name="Volatility"
                    unit="%"
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    domain={['auto', 'auto']}
                  />
                  <YAxis
                    type="number"
                    dataKey="expectedReturnPct"
                    name="Return"
                    unit="%"
                    tick={{ fill: '#94a3b8', fontSize: 10 }}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                    formatter={(val: any, name: string) => [typeof val === 'number' ? `${val.toFixed(2)}%` : String(val ?? ''), name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="expectedReturnPct"
                    name="Efficient Frontier"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Scatter
                    name="Current Portfolio"
                    data={[{ volatilityPct: data.current.volatilityPct, expectedReturnPct: data.current.expectedReturnPct }]}
                    fill="#f43f5e"
                  />
                  <Scatter
                    name="Max Sharpe"
                    data={[{ volatilityPct: data.maxSharpe.volatilityPct, expectedReturnPct: data.maxSharpe.expectedReturnPct }]}
                    fill="#10b981"
                  />
                  <Scatter
                    name="Min Variance"
                    data={[{ volatilityPct: data.minVariance.volatilityPct, expectedReturnPct: data.minVariance.expectedReturnPct }]}
                    fill="#f59e0b"
                  />
                  <Scatter
                    name="Risk Parity (ERC)"
                    data={[{ volatilityPct: data.riskParity.volatilityPct, expectedReturnPct: data.riskParity.expectedReturnPct }]}
                    fill="#a855f7"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Proposed Allocation Comparison Table */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-white">Hypothetical Target Weights & Rebalancing Delta (Advisory Read-Only)</h3>
              <span className="text-[11px] text-slate-400">No trades are executed automatically.</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Ticker</th>
                    <th className="py-2 px-3 text-right font-medium">Current %</th>
                    <th className="py-2 px-3 text-right font-medium">Min-Var %</th>
                    <th className="py-2 px-3 text-right font-medium">Max-Sharpe %</th>
                    <th className="py-2 px-3 text-right font-medium">Risk Parity %</th>
                    <th className="py-2 px-3 text-right font-medium">Δ Max-Sharpe</th>
                    <th className="py-2 pl-3 text-right font-medium">Δ Risk Parity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.proposedChanges.map((row) => (
                    <tr key={row.ticker} className="hover:bg-white/[0.02]">
                      <td className="py-2 pr-3 font-bold text-white">{row.ticker}</td>
                      <td className="py-2 px-3 text-right text-slate-200">{row.currentWeightPct.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-amber-300">{row.minVarWeightPct.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-emerald-400 font-semibold">{row.maxSharpeWeightPct.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-purple-300">{row.riskParityWeightPct.toFixed(1)}%</td>
                      <td className={`py-2 px-3 text-right ${row.deltaMaxSharpePct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {row.deltaMaxSharpePct >= 0 ? '+' : ''}{row.deltaMaxSharpePct.toFixed(1)}%
                      </td>
                      <td className={`py-2 pl-3 text-right ${row.deltaRiskParityPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {row.deltaRiskParityPct >= 0 ? '+' : ''}{row.deltaRiskParityPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <MethodologyBox
            summary={data.methodology.explanation}
            bullets={data.methodology.limitations}
          />
        </>
      ) : null}
    </div>
  );
};
