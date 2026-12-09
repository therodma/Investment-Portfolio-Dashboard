import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AnalysisPeriod, Portfolio, QuantRiskResponse } from '../../types';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BenchmarkSelector,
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

export const RiskAnalyticsPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [period, setPeriod] = useState<AnalysisPeriod>('1Y');
  const [benchmark, setBenchmark] = useState<string>('SPY');
  const [confidence, setConfidence] = useState<number>(0.95);
  const [rfInput, setRfInput] = useState<string>('');
  const [appliedRf, setAppliedRf] = useState<number | null>(null);
  const [data, setData] = useState<QuantRiskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getQuantRisk(portfolio.id, period, benchmark, confidence, appliedRf);
      setData(res);
      if (appliedRf === null && res.config?.riskFreeRatePct !== undefined) {
        setRfInput(res.config.riskFreeRatePct.toFixed(2));
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load risk analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [portfolio.id, portfolio.holdings.length, portfolio.updatedAt, period, benchmark, confidence, appliedRf]);

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Risk Analysis"
        description="Add holdings to calculate Sharpe, Sortino, Treynor, Maximum Drawdown, Beta, Jensen's Alpha, Value at Risk (VaR), and CVaR."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-white">Institutional Risk & Tail-Exposure Analytics</h2>
          <p className="text-xs text-slate-400">
            Configure benchmark, US T-Bill risk-free rate, VaR/CVaR confidence interval, and observation window
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <PeriodSelector value={period} onChange={setPeriod} />
          <BenchmarkSelector value={benchmark} onChange={setBenchmark} />

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Conf:</span>
            <select
              value={confidence}
              onChange={(e) => setConfidence(Number(e.target.value))}
              className="bg-[#0a0a0b] border border-white/10 text-xs text-slate-200 font-mono rounded-lg px-2 py-1.5"
            >
              <option value={0.9}>90%</option>
              <option value={0.95}>95%</option>
              <option value={0.99}>99%</option>
            </select>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = Number(rfInput);
              if (!isNaN(val) && val >= 0 && val <= 30) {
                setAppliedRf(val);
              }
            }}
            className="flex items-center gap-1.5"
          >
            <span className="text-[11px] text-slate-400">Rf%:</span>
            <input
              type="number"
              step="0.05"
              min="0"
              max="30"
              value={rfInput}
              onChange={(e) => setRfInput(e.target.value)}
              className="w-16 bg-[#0a0a0b] border border-white/10 text-xs text-slate-100 font-mono rounded-lg px-2 py-1.5"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 rounded-lg cursor-pointer"
            >
              Set
            </button>
            {appliedRf !== null && (
              <button
                type="button"
                onClick={() => setAppliedRf(null)}
                className="text-[11px] text-blue-400 hover:underline cursor-pointer"
              >
                T-Bill Auto
              </button>
            )}
          </form>
        </div>
      </div>

      {loading ? (
        <QuantLoadingState message="Calculating historical & parametric risk distributions..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={load} />
      ) : data ? (
        <>
          <DataMetaBanner meta={data.meta} />

          {/* 14 Institutional Risk Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <QuantMetricTile
              label="Annualized Volatility"
              value={fmtPct(data.metrics.annualizedVolatilityPct, false)}
              sublabel={`Daily Std Dev: ${fmtPct(data.metrics.dailyStdDevPct, false)} | Monthly: ${fmtPct(data.metrics.monthlyStdDevPct, false)}`}
              tooltip="Sample daily return standard deviation multiplied by sqrt(252)."
              classification="Historical"
            />
            <QuantMetricTile
              label="Sharpe Ratio"
              value={fmtNum(data.metrics.sharpeRatio)}
              tone={(data.metrics.sharpeRatio ?? 0) >= 1 ? 'positive' : 'neutral'}
              sublabel={`Excess return per unit of total volatility (Rf=${data.config.riskFreeRatePct.toFixed(2)}%)`}
              tooltip="(Annualized Portfolio Return - Risk-Free Rate) / Annualized Volatility."
              classification="Historical"
            />
            <QuantMetricTile
              label="Sortino Ratio"
              value={fmtNum(data.metrics.sortinoRatio)}
              tone={(data.metrics.sortinoRatio ?? 0) >= 1.2 ? 'positive' : 'neutral'}
              sublabel={`Downside Deviation: ${fmtPct(data.metrics.downsideDeviationPct, false)}`}
              tooltip="(Annualized Return - Rf) / Annualized Downside Deviation below risk-free threshold. Penalizes only harmful downside volatility."
              classification="Historical"
            />
            <QuantMetricTile
              label="Treynor Ratio"
              value={fmtNum(data.metrics.treynorRatio)}
              sublabel={`Beta vs ${benchmark}: ${fmtNum(data.metrics.beta)}`}
              tooltip="(Annualized Return - Rf) / Portfolio Beta. Measures excess return earned per unit of systematic market risk."
              classification="Statistical"
            />

            <QuantMetricTile
              label="Maximum Drawdown"
              value={fmtPct(data.metrics.maxDrawdownPct)}
              tone="negative"
              sublabel={
                data.metrics.maxDrawdownPeakDate
                  ? `${data.metrics.maxDrawdownPeakDate} → ${data.metrics.maxDrawdownTroughDate}${data.metrics.maxDrawdownRecoveryDate ? ` (Rec: ${data.metrics.maxDrawdownRecoveryDate})` : ' (Unrecovered)'}`
                  : 'N/A'
              }
              tooltip="Worst peak-to-trough percentage decline across aligned historical trading days."
              classification="Historical"
            />
            <QuantMetricTile
              label={`Portfolio Beta & Jensen's Alpha`}
              value={`${fmtNum(data.metrics.beta)} β  /  ${fmtPct(data.metrics.jensensAlphaPct)} α`}
              tone={(data.metrics.jensensAlphaPct ?? 0) >= 0 ? 'positive' : 'negative'}
              sublabel={`Benchmark: ${benchmark} • Current DD: ${fmtPct(data.metrics.currentDrawdownPct)}`}
              tooltip="Beta = Cov(Rp, Rb)/Var(Rb). Jensen's Alpha = Rp - [Rf + Beta*(Rb - Rf)] annualized."
              classification="Statistical"
            />
            <QuantMetricTile
              label={`Tracking Error & Info Ratio`}
              value={`${fmtPct(data.metrics.trackingErrorPct, false)} / ${fmtNum(data.metrics.informationRatio, 3)}`}
              sublabel={`Active risk relative to ${benchmark}`}
              tooltip="Tracking Error is annualized std dev of (Rp - Rb). Information Ratio = Annualized Active Return / Tracking Error."
              classification="Historical"
            />
            <QuantMetricTile
              label={`Downside Deviation`}
              value={fmtPct(data.metrics.downsideDeviationPct, false)}
              sublabel="Annualized semi-deviation below daily Rf"
              tooltip="Measures dispersion strictly from returns falling below the daily risk-free minimum acceptable return."
              classification="Historical"
            />

            <QuantMetricTile
              label={`Historical VaR (${Math.round(confidence * 100)}%, 1D)`}
              value={data.metrics.historicalVarPct !== null ? `-${data.metrics.historicalVarPct.toFixed(2)}%` : 'N/A'}
              tone="negative"
              sublabel={`Est. 1-day loss threshold: ${fmtMoney(data.metrics.historicalVarDollars)}`}
              tooltip="Empirical quantile loss at (1 - confidence) of observed daily returns without assuming normality."
              classification="Empirical Tail"
            />
            <QuantMetricTile
              label={`Parametric VaR (${Math.round(confidence * 100)}%, 1D)`}
              value={data.metrics.parametricVarPct !== null ? `-${data.metrics.parametricVarPct.toFixed(2)}%` : 'N/A'}
              tone="negative"
              sublabel={`Normal dist. est: ${fmtMoney(data.metrics.parametricVarDollars)}`}
              tooltip="Gaussian Normal Value at Risk: -(mu_daily + z * sigma_daily). Can underestimate fat-tailed market crashes."
              classification="Parametric"
            />
            <QuantMetricTile
              label={`Historical CVaR / Expected Shortfall`}
              value={data.metrics.historicalCvarPct !== null ? `-${data.metrics.historicalCvarPct.toFixed(2)}%` : 'N/A'}
              tone="negative"
              sublabel={`Avg loss beyond VaR tail: ${fmtMoney(data.metrics.historicalCvarDollars)}`}
              tooltip="Conditional Value at Risk (Expected Shortfall): mean loss across all days worse than the VaR threshold."
              classification="Empirical Tail"
            />
            <QuantMetricTile
              label={`Parametric CVaR (${Math.round(confidence * 100)}%, 1D)`}
              value={data.metrics.parametricCvarPct !== null ? `-${data.metrics.parametricCvarPct.toFixed(2)}%` : 'N/A'}
              tone="negative"
              sublabel="Closed-form Gaussian expected tail shortfall"
              tooltip="Analytical normal expected shortfall using standard normal PDF at the confidence quantile."
              classification="Parametric"
            />
          </div>

          {/* Charts: Underwater Drawdown + Return Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Historical Underwater Drawdown (%)</h3>
                <span className="text-[11px] font-mono text-rose-400">
                  Max DD: {fmtPct(data.metrics.maxDrawdownPct)}
                </span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.drawdownSeries}>
                    <defs>
                      <linearGradient id="ddGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={30} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [typeof val === 'number' ? `${val.toFixed(2)}%` : String(val ?? ''), 'Drawdown']}
                    />
                    <Area type="monotone" dataKey="drawdownPct" stroke="#f43f5e" strokeWidth={2} fill="url(#ddGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-white">Daily Return Distribution Histogram</h3>
                <span className="text-[11px] font-mono text-slate-400">Empirical Trading Days</span>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.returnDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="bucket" tick={{ fill: '#94a3b8', fontSize: 10 }} minTickGap={16} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [`${val ?? 0} days`, 'Frequency']}
                    />
                    <Bar dataKey="count" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <MethodologyBox
            title="Classification: Historical Observations vs. Statistical Estimates"
            summary="Financial risk metrics separate directly observed empirical series from parametric/OLS statistical estimates."
            bullets={[
              `Historical Observations: ${data.classifications.historicalObservations.join('; ')}`,
              `Statistical Estimates: ${data.classifications.statisticalEstimates.join('; ')}`,
              `Assumptions & Limitations: ${data.classifications.forwardAssumptions.join('; ')}`,
            ]}
          />
        </>
      ) : null}
    </div>
  );
};
