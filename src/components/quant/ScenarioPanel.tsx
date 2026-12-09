import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { Portfolio, ScenarioResponse } from '../../types';
import {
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
  fmtMoney,
  fmtPct,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
  QuantMetricTile,
} from './QuantShared';

const PRESETS = [
  { id: 'broad_market_drop', label: 'Broad Market Correction (-15%, Beta-Implied)' },
  { id: 'tech_selloff', label: 'Technology Sector Selloff (-20% Tech)' },
  { id: 'rate_hike', label: 'Interest Rate Hike Shock (+150 bps)' },
  { id: 'rate_cut', label: 'Interest Rate Cut Rally (-100 bps)' },
  { id: 'recession_decline', label: 'Recession Contraction (-25%, Beta-Implied)' },
  { id: 'volatility_spike', label: 'Volatility Spike (VIX > 40, -12% Beta)' },
];

const HISTORICAL_CRISES = [
  { id: 'covid_2020', label: '2020 COVID-19 Market Crash (Feb 19 – Mar 23, 2020)' },
  { id: 'downturn_2022', label: '2022 Inflation & Tightening Bear Market (Jan – Oct 2022)' },
  { id: 'gfc_2008', label: '2008 Global Financial Crisis (Oct 2007 – Mar 2009)' },
];

export const ScenarioPanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [mode, setMode] = useState<'preset' | 'custom' | 'historical'>('preset');
  const [presetId, setPresetId] = useState('broad_market_drop');
  const [crisisId, setCrisisId] = useState<'gfc_2008' | 'covid_2020' | 'downturn_2022'>('covid_2020');
  const [marketShockPct, setMarketShockPct] = useState(-10);
  const [sectorShocks, setSectorShocks] = useState<Record<string, number>>({});
  const [tickerShocks, setTickerShocks] = useState<Record<string, number>>({});

  const [data, setData] = useState<ScenarioResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uniqueSectors: string[] = Array.from(new Set(portfolio.holdings.map((h) => String(h.sector || 'Equities'))));

  const run = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.runScenario({
        portfolioId: portfolio.id,
        scenarioType: mode,
        presetId: mode === 'preset' ? presetId : undefined,
        historicalCrisisId: mode === 'historical' ? crisisId : undefined,
        customShocks:
          mode === 'custom'
            ? {
                marketShockPct,
                sectorShocksPct: sectorShocks,
                tickerShocksPct: tickerShocks,
              }
            : undefined,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Scenario stress test failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (portfolio.holdings.length > 0) run();
  }, [portfolio.id, portfolio.holdings.length, mode, presetId, crisisId]);

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Stress Testing"
        description="Add positions to evaluate macro shocks, custom sector/ticker scenarios, and historical market crisis replays."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Scenario Analysis & Historical Crisis Stress Testing</h2>
            <p className="text-xs text-slate-400">
              Clearly separates hypothetical price shocks, OLS Beta-implied factor shocks, and observed historical crisis drawdowns
            </p>
          </div>
          <div className="inline-flex bg-[#0a0a0b] border border-white/10 rounded-lg p-0.5 text-xs">
            {[
              { id: 'preset', label: 'Macro Presets' },
              { id: 'custom', label: 'Custom Shocks' },
              { id: 'historical', label: 'Historical Crises' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id as any)}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
                  mode === tab.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {mode === 'preset' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPresetId(p.id)}
                className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                  presetId === p.id
                    ? 'bg-blue-600/15 border-blue-500/40 text-white font-semibold'
                    : 'bg-[#0a0a0b] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        {mode === 'historical' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {HISTORICAL_CRISES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCrisisId(c.id as any)}
                className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                  crisisId === c.id
                    ? 'bg-rose-500/15 border-rose-500/40 text-white font-semibold'
                    : 'bg-[#0a0a0b] border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        {mode === 'custom' && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Broad Market Shock (%)</label>
                <input
                  type="number"
                  step="1"
                  value={marketShockPct}
                  onChange={(e) => setMarketShockPct(Number(e.target.value))}
                  className="w-28 bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                />
              </div>
              {uniqueSectors.map((sec) => (
                <div key={sec}>
                  <label className="block text-[11px] text-slate-400 mb-1">{sec} Override (%)</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="Beta/Mkt"
                    value={sectorShocks[sec] ?? ''}
                    onChange={(e) => {
                      const next = { ...sectorShocks };
                      if (e.target.value === '') delete next[sec];
                      else next[sec] = Number(e.target.value);
                      setSectorShocks(next);
                    }}
                    className="w-28 bg-[#0a0a0b] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/5">
              <span className="text-[11px] text-slate-400 mr-1">Ticker Overrides (%):</span>
              {portfolio.holdings.map((h) => (
                <div key={h.ticker} className="flex items-center gap-1 bg-[#0a0a0b] border border-white/10 rounded-lg px-2 py-1">
                  <span className="text-xs font-mono font-bold text-white">{h.ticker}</span>
                  <input
                    type="number"
                    step="1"
                    placeholder="Auto"
                    value={tickerShocks[h.ticker] ?? ''}
                    onChange={(e) => {
                      const next = { ...tickerShocks };
                      if (e.target.value === '') delete next[h.ticker];
                      else next[h.ticker] = Number(e.target.value);
                      setTickerShocks(next);
                    }}
                    className="w-16 bg-transparent text-xs font-mono text-blue-400 text-right focus:outline-none"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={run}
                className="ml-auto px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Apply Custom Stress Test
              </button>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <QuantLoadingState message="Evaluating stress impact across holdings & sectors..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={run} />
      ) : data ? (
        <>
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm font-bold text-white">{data.scenarioName}</span>
              <p className="text-xs text-slate-400 mt-0.5">{data.description}</p>
            </div>
            <span className="text-[11px] font-mono px-2.5 py-1 rounded border border-white/10 text-blue-300 bg-blue-500/10">
              {data.methodClassification}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <QuantMetricTile label="Current Portfolio Value" value={fmtMoney(data.currentPortfolioValue)} />
            <QuantMetricTile
              label="Stressed Portfolio Value"
              value={fmtMoney(data.projectedPortfolioValue)}
              tone={data.dollarImpact >= 0 ? 'positive' : 'negative'}
            />
            <QuantMetricTile
              label="Estimated Dollar & % Impact"
              value={`${fmtMoney(data.dollarImpact)} (${fmtPct(data.percentImpact)})`}
              tone={data.dollarImpact >= 0 ? 'positive' : 'negative'}
              sublabel={data.crisisPeriod ? `Window: ${data.crisisPeriod.startDate} → ${data.crisisPeriod.endDate}` : undefined}
            />
          </div>

          {data.unavailableTickers && data.unavailableTickers.length > 0 && (
            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-2.5 text-xs text-amber-300">
              Note: {data.unavailableTickers.join(', ')} did not yet trade publicly during {data.scenarioName}; held unchanged (0% replay) without fabricated backfilling.
            </div>
          )}

          {/* Chart & Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Holding Dollar Impact Attribution ($)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.holdingsImpact} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis type="number" tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v)}`} />
                    <YAxis type="category" dataKey="ticker" tick={{ fill: '#e2e8f0', fontSize: 11 }} width={56} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }}
                      formatter={(val: any) => [typeof val === 'number' ? fmtMoney(val) : String(val ?? ''), 'Impact']}
                    />
                    <Bar dataKey="dollarChange" radius={[0, 4, 4, 0]}>
                      {data.holdingsImpact.map((h, i) => (
                        <Cell key={i} fill={h.dollarChange >= 0 ? '#10b981' : '#f43f5e'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Sector Stress Exposure</h3>
              <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Sector</th>
                    <th className="py-2 px-3 text-right font-medium">Current</th>
                    <th className="py-2 px-3 text-right font-medium">Projected</th>
                    <th className="py-2 pl-3 text-right font-medium">Impact</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {data.sectorImpact.map((s) => (
                    <tr key={s.sector}>
                      <td className="py-2 pr-3 font-sans text-slate-200">{s.sector}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{fmtMoney(s.currentValue)}</td>
                      <td className="py-2 px-3 text-right text-slate-200">{fmtMoney(s.projectedValue)}</td>
                      <td className={`py-2 pl-3 text-right font-semibold ${s.dollarChange >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {fmtMoney(s.dollarChange)} ({fmtPct(s.percentChange)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 text-xs text-slate-400">
            <strong className="text-slate-200">Methodology Distinction:</strong> {data.methodologyNote}
          </div>
        </>
      ) : null}
    </div>
  );
};
