import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { MonteCarloResponse, Portfolio } from '../../types';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  fmtMoney,
  fmtPct,
  QuantEmptyActionProps,
  QuantErrorState,
  QuantLoadingState,
  QuantMetricTile,
} from './QuantShared';

export const MonteCarloPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
}) => {
  const defaultVal = Math.max(10000, Math.round(portfolio.totalValue || 25000));
  const [initialValue, setInitialValue] = useState(defaultVal);
  const [horizonYears, setHorizonYears] = useState(10);
  const [simulations, setSimulations] = useState<1000 | 5000 | 10000>(1000);
  const [monthlyContribution, setMonthlyContribution] = useState(500);
  const [goalAmount, setGoalAmount] = useState(defaultVal * 3);
  const [inflationRatePct, setInflationRatePct] = useState(2.5);
  const [adjustForInflation, setAdjustForInflation] = useState(false);
  const [expRetOverride, setExpRetOverride] = useState('');
  const [volOverride, setVolOverride] = useState('');
  const [seed, setSeed] = useState(42);

  const [data, setData] = useState<MonteCarloResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.runMonteCarlo({
        portfolioId: portfolio.id,
        initialValue,
        horizonYears,
        simulations,
        monthlyContribution,
        expectedReturnOverridePct: expRetOverride.trim() !== '' ? Number(expRetOverride) : null,
        volatilityOverridePct: volOverride.trim() !== '' ? Number(volOverride) : null,
        inflationRatePct,
        goalAmount,
        seed,
        adjustForInflation,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Monte Carlo simulation failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    run();
  }, [portfolio.id, portfolio.holdings.length]);

  // Build stacked band fields for p5->p25->p50->p75->p95 fan chart
  const fanBands = (data?.fanChart || []).map((pt) => ({
    ...pt,
    bandLow: Math.max(0, pt.p25 - pt.p5),
    bandMidLow: Math.max(0, pt.p50 - pt.p25),
    bandMidHigh: Math.max(0, pt.p75 - pt.p50),
    bandHigh: Math.max(0, pt.p95 - pt.p75),
  }));

  const sampleKeys =
    data?.samplePaths && data.samplePaths.length > 0
      ? Object.keys(data.samplePaths[0]).filter((k) => k.startsWith('path'))
      : [];

  return (
    <div className="space-y-5">
      {portfolio.holdings.length === 0 && (onAddHolding || onLoadStarterPortfolio) && (
        <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
          <span>
            Simulating a baseline portfolio (8% expected return, 15% volatility) because your portfolio has no holdings yet.
          </span>
          <div className="flex items-center gap-2">
            {onAddHolding && (
              <button
                type="button"
                onClick={onAddHolding}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-lg cursor-pointer"
              >
                + Add Position
              </button>
            )}
            {onLoadStarterPortfolio && (
              <button
                type="button"
                disabled={loadingStarter}
                onClick={onLoadStarterPortfolio}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {loadingStarter ? 'Loading...' : 'Load Starter Portfolio'}
              </button>
            )}
          </div>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Correlated Multivariate Monte Carlo Simulation</h2>
            <p className="text-xs text-slate-400">
              Models 1,000–10,000 correlated Geometric Brownian Motion paths using Cholesky decomposition of asset covariance
            </p>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Simulating...' : `Run ${simulations.toLocaleString()} Paths`}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Paths</label>
            <select
              value={simulations}
              onChange={(e) => setSimulations(Number(e.target.value) as 1000 | 5000 | 10000)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            >
              <option value={1000}>1,000</option>
              <option value={5000}>5,000</option>
              <option value={10000}>10,000</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Horizon (Yrs)</label>
            <input
              type="number"
              min={1}
              max={40}
              value={horizonYears}
              onChange={(e) => setHorizonYears(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Initial ($)</label>
            <input
              type="number"
              min={100}
              step={1000}
              value={initialValue}
              onChange={(e) => setInitialValue(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Monthly Contrib ($)</label>
            <input
              type="number"
              min={0}
              step={100}
              value={monthlyContribution}
              onChange={(e) => setMonthlyContribution(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Financial Goal ($)</label>
            <input
              type="number"
              min={0}
              step={5000}
              value={goalAmount}
              onChange={(e) => setGoalAmount(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Exp Return % (Auto)</label>
            <input
              type="number"
              step="0.5"
              value={expRetOverride}
              onChange={(e) => setExpRetOverride(e.target.value)}
              placeholder="Hist"
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Volatility % (Auto)</label>
            <input
              type="number"
              step="0.5"
              value={volOverride}
              onChange={(e) => setVolOverride(e.target.value)}
              placeholder="Hist"
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Seed / Infl %</label>
            <div className="flex gap-1">
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="w-1/2 bg-[#0a0a0b] border border-white/10 rounded-lg px-1.5 py-1.5 text-slate-100 font-mono"
                title="Reproducible random seed"
              />
              <input
                type="number"
                step="0.2"
                value={inflationRatePct}
                onChange={(e) => setInflationRatePct(Number(e.target.value))}
                className="w-1/2 bg-[#0a0a0b] border border-white/10 rounded-lg px-1.5 py-1.5 text-slate-100 font-mono"
                title="Annual inflation rate %"
              />
            </div>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={adjustForInflation}
            onChange={(e) => setAdjustForInflation(e.target.checked)}
            className="accent-blue-500"
          />
          <span>Report projected balances in inflation-adjusted real dollars ({inflationRatePct}%/yr)</span>
        </label>
      </form>

      {loading ? (
        <QuantLoadingState message={`Generating ${simulations.toLocaleString()} Cholesky-correlated stochastic trajectories...`} />
      ) : error ? (
        <QuantErrorState error={error} onRetry={run} />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Median Terminal Value (50th Pct)"
              value={fmtMoney(data.summary.medianTerminalValue)}
              tone="accent"
              sublabel={`Contributed: ${fmtMoney(data.summary.totalContributions)} | Mean: ${fmtMoney(data.summary.meanTerminalValue)}`}
            />
            <QuantMetricTile
              label="5th – 95th Percentile Range"
              value={`${fmtMoney(data.summary.p5)} – ${fmtMoney(data.summary.p95)}`}
              sublabel={`25th: ${fmtMoney(data.summary.p25)} | 75th: ${fmtMoney(data.summary.p75)}`}
            />
            <QuantMetricTile
              label="Goal & Loss Probabilities"
              value={`${data.summary.goalProbabilityPct.toFixed(1)}% Goal  /  ${data.summary.lossProbabilityPct.toFixed(1)}% Loss`}
              tone={data.summary.goalProbabilityPct >= 60 ? 'positive' : 'neutral'}
              sublabel={`Prob ≥ ${fmtMoney(goalAmount)} vs Prob < Principal`}
            />
            <QuantMetricTile
              label="Modeled Return / Vol & Runtime"
              value={`${fmtPct(data.summary.assumedPortfolioReturnPct)} / ${fmtPct(data.summary.assumedPortfolioVolatilityPct, false)}`}
              sublabel={`Worst: ${fmtMoney(data.summary.worstCaseValue)} | ${data.executionMs.toFixed(1)} ms`}
            />
          </div>

          {/* Percentile Fan Chart */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-white">
                Projected Wealth Percentile Fan Chart (5th / 25th / 50th / 75th / 95th)
              </h3>
              <span className="text-[11px] font-mono text-slate-400">{data.summary.correlationMethod}</span>
            </div>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={fanBands}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                    formatter={(val: any, name: string) => [typeof val === 'number' ? fmtMoney(val) : String(val ?? ''), name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="p5" name="5th Percentile" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.08} strokeDasharray="3 3" />
                  <Area type="monotone" dataKey="p25" name="25th Percentile" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} />
                  <Area type="monotone" dataKey="p75" name="75th Percentile" stroke="#10b981" fill="#10b981" fillOpacity={0.14} />
                  <Area type="monotone" dataKey="p95" name="95th Percentile" stroke="#06b6d4" fill="#06b6d4" fillOpacity={0.08} strokeDasharray="3 3" />
                  <Line type="monotone" dataKey="p50" name="Median (50th)" stroke="#3b82f6" strokeWidth={2.5} dot={false} />
                  <Line type="monotone" dataKey="contributions" name="Contributed Basis" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Sample Paths & Terminal Distribution Histogram */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Sample Simulated Trajectories (First 12 Paths)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.samplePaths}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="year" tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(y) => `Yr ${y}`} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any, name: string) => [typeof val === 'number' ? fmtMoney(val) : String(val ?? ''), name]}
                    />
                    {sampleKeys.slice(0, 12).map((k, idx) => (
                      <Line
                        key={k}
                        type="monotone"
                        dataKey={k}
                        stroke={idx % 2 === 0 ? '#3b82f6' : '#10b981'}
                        strokeOpacity={0.55}
                        strokeWidth={1.3}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Terminal Wealth Probability Distribution</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.histogram}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="binLabel" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={14} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [`${val ?? 0} paths`, 'Simulations']}
                    />
                    <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                      {data.histogram.map((b, i) => (
                        <Cell key={i} fill={b.isLoss ? '#f43f5e' : '#3b82f6'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 text-xs text-slate-400">
            <strong className="text-slate-200">Simulation Disclaimer:</strong> {data.disclaimer}
          </div>
        </>
      ) : null}
    </div>
  );
};
