import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { BacktestRequest, BacktestResponse, Portfolio } from '../../types';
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
  BENCHMARK_OPTIONS,
  DataMetaBanner,
  fmtMoney,
  fmtNum,
  fmtPct,
  MethodologyBox,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
  QuantMetricTile,
} from './QuantShared';

export const BacktestPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const defaultEnd = new Date().toISOString().split('T')[0];
  const defaultStart = new Date(Date.now() - 3 * 365 * 86400 * 1000).toISOString().split('T')[0];

  const [initialCapital, setInitialCapital] = useState(10000);
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [strategy, setStrategy] = useState<BacktestRequest['strategy']>('current');
  const [rebalanceFrequency, setRebalanceFrequency] = useState<BacktestRequest['rebalanceFrequency']>('quarterly');
  const [recurringContribution, setRecurringContribution] = useState(250);
  const [transactionCostBps, setTransactionCostBps] = useState(5);
  const [benchmarkTicker, setBenchmarkTicker] = useState('SPY');
  const [reinvestDividends, setReinvestDividends] = useState(true);
  const [customWeights, setCustomWeights] = useState<Record<string, number>>({});

  const [data, setData] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (portfolio.holdings.length > 0 && Object.keys(customWeights).length === 0) {
      const init: Record<string, number> = {};
      portfolio.holdings.forEach((h) => {
        init[h.ticker] = h.allocationPercent;
      });
      setCustomWeights(init);
    }
  }, [portfolio.holdings]);

  const run = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.runBacktest({
        portfolioId: portfolio.id,
        initialCapital,
        startDate,
        endDate,
        rebalanceFrequency,
        strategy,
        customWeights: strategy === 'custom' ? customWeights : undefined,
        recurringContribution,
        transactionCostBps,
        benchmarkTicker,
        reinvestDividends,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Backtest failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (portfolio.holdings.length > 0) run();
  }, [portfolio.id, portfolio.holdings.length]);

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Historical Backtesting"
        description="Add portfolio holdings to run historical strategy backtests with rebalancing schedules, transaction costs, and dividend reinvestment."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Configuration Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
        className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Historical Portfolio Strategy Backtester</h2>
            <p className="text-xs text-slate-400">
              Look-ahead-bias-free simulation using strictly trailing market information at every rebalance date
            </p>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Simulating...' : 'Run Backtest'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Strategy</label>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as any)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100"
            >
              <option value="current">Current Weights</option>
              <option value="equal_weight">Equal Weight (1/N)</option>
              <option value="min_variance">Trailing Min-Variance</option>
              <option value="max_sharpe">Trailing Max-Sharpe</option>
              <option value="risk_parity">Trailing Risk Parity</option>
              <option value="custom">Custom Allocations</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Rebalancing</label>
            <select
              value={rebalanceFrequency}
              onChange={(e) => setRebalanceFrequency(e.target.value as any)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100"
            >
              <option value="none">Buy & Hold</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Initial Capital ($)</label>
            <input
              type="number"
              min={100}
              step={500}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Monthly Contrib ($)</label>
            <input
              type="number"
              min={0}
              step={50}
              value={recurringContribution}
              onChange={(e) => setRecurringContribution(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Tx Cost (bps)</label>
            <input
              type="number"
              min={0}
              max={200}
              step={1}
              value={transactionCostBps}
              onChange={(e) => setTransactionCostBps(Number(e.target.value))}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100 font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Benchmark</label>
            <select
              value={benchmarkTicker}
              onChange={(e) => setBenchmarkTicker(e.target.value)}
              className="w-full bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1.5 text-slate-100"
            >
              {BENCHMARK_OPTIONS.map((b) => (
                <option key={b.ticker} value={b.ticker}>
                  {b.ticker}
                </option>
              ))}
            </select>
          </div>
        </div>

        {strategy === 'custom' && (
          <div className="pt-2 border-t border-white/5 flex flex-wrap gap-3 items-center">
            <span className="text-[11px] text-slate-400">Custom Target Weights (%):</span>
            {portfolio.holdings.map((h) => (
              <div key={h.ticker} className="flex items-center gap-1.5 bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1">
                <span className="text-xs font-mono font-bold text-white">{h.ticker}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={customWeights[h.ticker] ?? 0}
                  onChange={(e) => setCustomWeights({ ...customWeights, [h.ticker]: Number(e.target.value) })}
                  className="w-14 bg-transparent text-xs font-mono text-blue-400 text-right focus:outline-none"
                />
                <span className="text-[11px] text-slate-500">%</span>
              </div>
            ))}
          </div>
        )}

        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={reinvestDividends}
            onChange={(e) => setReinvestDividends(e.target.checked)}
            className="accent-blue-500"
          />
          <span>Reinvest historical corporate dividends on ex-dividend dates</span>
        </label>
      </form>

      {loading ? (
        <QuantLoadingState message="Executing historical strategy simulation without look-ahead bias..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={run} />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Final Portfolio Value"
              value={fmtMoney(data.summary.finalValue)}
              tone="positive"
              sublabel={`Total Contributed: ${fmtMoney(data.summary.totalContributed)} | ${benchmarkTicker}: ${fmtMoney(data.summary.benchmarkFinalValue)}`}
            />
            <QuantMetricTile
              label="Cumulative & Annualized Return"
              value={`${fmtPct(data.summary.cumulativeReturnPct)} / ${fmtPct(data.summary.annualizedReturnPct)}`}
              tone={data.summary.cumulativeReturnPct >= 0 ? 'positive' : 'negative'}
              sublabel={`${benchmarkTicker}: ${fmtPct(data.summary.benchmarkCumulativeReturnPct)} (${fmtPct(data.summary.benchmarkAnnualizedReturnPct)} ann.)`}
            />
            <QuantMetricTile
              label="Volatility & Sharpe Ratio"
              value={`${fmtPct(data.summary.volatilityPct, false)} / ${fmtNum(data.summary.sharpeRatio)}`}
              sublabel={`Max Drawdown: ${fmtPct(data.summary.maxDrawdownPct)} (${benchmarkTicker}: ${fmtPct(data.summary.benchmarkMaxDrawdownPct)})`}
            />
            <QuantMetricTile
              label="Turnover, Tx Costs & Dividends"
              value={`${fmtNum(data.summary.annualizedTurnoverPct, 1)}% / ${fmtMoney(data.summary.totalTransactionCosts)}`}
              sublabel={`${data.summary.rebalanceCount} rebalances • Divs reinvested: ${fmtMoney(data.summary.dividendsReinvestedTotal)}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Backtested Equity Curve vs. {benchmarkTicker} & Contributed Capital</h3>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.equityCurve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={30} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any, name: string) => [typeof val === 'number' ? fmtMoney(val) : String(val ?? ''), name]}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line type="monotone" dataKey="portfolioValue" name="Strategy Portfolio" stroke="#10b981" strokeWidth={2.2} dot={false} />
                    <Line type="monotone" dataKey="benchmarkValue" name={benchmarkTicker} stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 4" dot={false} />
                    <Line type="monotone" dataKey="investedCapital" name="Contributed Basis" stroke="#3b82f6" strokeWidth={1.5} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Strategy Historical Drawdown (%)</h3>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.equityCurve}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={30} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [typeof val === 'number' ? `${val.toFixed(2)}%` : String(val ?? ''), 'Drawdown']}
                    />
                    <Area type="monotone" dataKey="drawdownPct" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.2} strokeWidth={1.8} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <MethodologyBox
            title="Bias Disclosures, Rebalancing Rules & Backtest Limitations"
            summary="Important disclosures regarding survivorship bias, look-ahead prevention, and reconstructed allocation modeling."
            bullets={data.disclosures}
          />
        </>
      ) : null}
    </div>
  );
};
