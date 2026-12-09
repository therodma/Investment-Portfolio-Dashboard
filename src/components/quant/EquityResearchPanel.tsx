import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { FundamentalMetrics, Portfolio } from '../../types';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Search, Plus, X } from 'lucide-react';
import { fmtCompactMoney, QuantErrorState, QuantLoadingState } from './QuantShared';

export const EquityResearchPanel: React.FC<{ portfolio: Portfolio }> = ({ portfolio }) => {
  const holdingsTickersKey = portfolio.holdings.slice(0, 3).map((h) => h.ticker).join(',');
  const initialTickers = holdingsTickersKey ? holdingsTickersKey.split(',') : ['AAPL', 'MSFT'];
  const [tickers, setTickers] = useState<string[]>(initialTickers);
  const [tickerInput, setTickerInput] = useState('');
  const [data, setData] = useState<{ fundamentals: FundamentalMetrics[]; suggestedPeers: string[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const next = holdingsTickersKey ? holdingsTickersKey.split(',') : ['AAPL', 'MSFT'];
    setTickers(next);
  }, [portfolio.id, holdingsTickersKey]);

  const load = async (list: string[] = tickers) => {
    if (list.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getFundamentals(list);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load SEC EDGAR & equity research data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(tickers);
  }, [tickers.join(',')]);

  const addTicker = (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!clean || tickers.includes(clean)) return;
    setTickers((prev) => [...prev.slice(-4), clean]);
    setTickerInput('');
  };

  const removeTicker = (sym: string) => {
    if (tickers.length <= 1) return;
    setTickers((prev) => prev.filter((t) => t !== sym));
  };

  const primary = data?.fundamentals?.[0];

  const metricRows: { label: string; key: keyof FundamentalMetrics; format: 'num' | 'pct' | 'money' | 'ratio' | 'unavailableNoteKey'; noteKey?: string }[] = [
    { label: 'Share Price', key: 'price', format: 'num' },
    { label: 'Market Cap', key: 'marketCap', format: 'money' },
    { label: 'Trailing P/E Ratio', key: 'trailingPE', format: 'ratio', noteKey: 'trailingPE' },
    { label: 'Forward P/E (Consensus)', key: 'forwardPE', format: 'ratio', noteKey: 'forwardPE' },
    { label: 'PEG Ratio (5Y Consensus)', key: 'pegRatio', format: 'ratio', noteKey: 'pegRatio' },
    { label: 'Price / Sales (P/S)', key: 'priceToSales', format: 'ratio' },
    { label: 'Price / Book (P/B)', key: 'priceToBook', format: 'ratio' },
    { label: 'EV / EBITDA', key: 'evToEbitda', format: 'ratio', noteKey: 'evToEbitda' },
    { label: 'Revenue Growth (YoY)', key: 'revenueGrowthYoYPct', format: 'pct' },
    { label: 'Earnings Growth (YoY)', key: 'earningsGrowthYoYPct', format: 'pct' },
    { label: 'Return on Equity (ROE)', key: 'roePct', format: 'pct' },
    { label: 'Return on Invested Capital (ROIC)', key: 'roicPct', format: 'pct' },
    { label: 'Operating Margin', key: 'operatingMarginPct', format: 'pct' },
    { label: 'Net Profit Margin', key: 'netMarginPct', format: 'pct' },
    { label: 'Free Cash Flow (FCF)', key: 'freeCashFlow', format: 'money' },
    { label: 'Debt / Equity', key: 'debtToEquity', format: 'ratio' },
    { label: 'Trailing Dividend Yield', key: 'dividendYieldPct', format: 'pct' },
    { label: 'Dividend Payout Ratio', key: 'dividendPayoutRatioPct', format: 'pct' },
  ];

  const renderVal = (m: FundamentalMetrics, row: (typeof metricRows)[number]) => {
    const raw = m[row.key] as number | null;
    if (raw === null || raw === undefined) {
      const tip = row.noteKey && m.unavailableNotes[row.noteKey];
      return (
        <span className="text-slate-500 text-[11px]" title={tip || 'Unavailable in public SEC/market feeds'}>
          Unavailable
        </span>
      );
    }
    if (row.format === 'money') return fmtCompactMoney(raw);
    if (row.format === 'pct') return `${raw.toFixed(2)}%`;
    if (row.format === 'ratio') return `${raw.toFixed(2)}x`;
    return `$${raw.toFixed(2)}`;
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Institutional Equity Fundamentals & Peer Comparison</h2>
            <p className="text-xs text-slate-400">
              Audited US GAAP filings via SEC EDGAR XBRL paired with Yahoo Finance live market valuation
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addTicker(tickerInput);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                placeholder="Add ticker (e.g. NVDA)"
                className="bg-[#0a0a0b] border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 font-mono w-44"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Compare
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">Comparing:</span>
          {tickers.map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5 bg-white/5 border border-white/10 px-2.5 py-1 rounded-lg font-mono text-white">
              {t}
              {tickers.length > 1 && (
                <button type="button" onClick={() => removeTicker(t)} className="text-slate-400 hover:text-rose-400 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}

          {data?.suggestedPeers && data.suggestedPeers.length > 0 && (
            <>
              <span className="text-slate-500 ml-2">Peers:</span>
              {data.suggestedPeers.map((peer) => (
                <button
                  key={peer}
                  type="button"
                  onClick={() => addTicker(peer)}
                  className="px-2 py-0.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-300 rounded font-mono text-[11px] cursor-pointer"
                >
                  + {peer}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {loading ? (
        <QuantLoadingState message="Fetching SEC EDGAR XBRL 10-K/10-Q fundamentals & market ratios..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={() => load(tickers)} />
      ) : data && data.fundamentals.length > 0 ? (
        <>
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-4 font-medium">Fundamental Metric</th>
                  {data.fundamentals.map((f) => (
                    <th key={f.ticker} className="py-2 px-4 text-right font-mono font-bold text-white">
                      <div>{f.ticker}</div>
                      <div className="text-[10px] font-sans font-normal text-slate-400 truncate max-w-[130px] ml-auto">{f.name}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono">
                {metricRows.map((row) => (
                  <tr key={row.label} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-4 font-sans text-slate-300">{row.label}</td>
                    {data.fundamentals.map((f) => (
                      <td key={f.ticker} className="py-2 px-4 text-right text-slate-100">
                        {renderVal(f, row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {primary && primary.historicalAnnuals.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-3">
                  {primary.ticker} — 5-Year Audited Revenue, Net Income & FCF (USD Billions)
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={primary.historicalAnnuals.map((a) => ({
                        fiscalYear: a.fiscalYear,
                        revenueB: a.revenue ? Number((a.revenue / 1e9).toFixed(2)) : 0,
                        netIncomeB: a.netIncome ? Number((a.netIncome / 1e9).toFixed(2)) : 0,
                        fcfB: a.freeCashFlow ? Number((a.freeCashFlow / 1e9).toFixed(2)) : 0,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis dataKey="fiscalYear" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                      <YAxis tick={{ fill: '#94a3b8', fontSize: 10 }} tickFormatter={(v) => `$${v}B`} />
                      <Tooltip contentStyle={{ backgroundColor: '#121216', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="revenueB" name="Revenue ($B)" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="netIncomeB" name="Net Income ($B)" fill="#10b981" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="fcfB" name="Free Cash Flow ($B)" fill="#a855f7" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5">
                <h3 className="text-sm font-semibold text-white mb-3">{primary.ticker} — Historical Annual Statement Summary</h3>
                <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="py-2 pr-3 font-medium">Fiscal Year</th>
                      <th className="py-2 px-3 text-right font-medium">Revenue</th>
                      <th className="py-2 px-3 text-right font-medium">Net Income</th>
                      <th className="py-2 px-3 text-right font-medium">FCF</th>
                      <th className="py-2 pl-3 text-right font-medium">EPS / Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {primary.historicalAnnuals.map((ann) => (
                      <tr key={ann.fiscalYear}>
                        <td className="py-2 pr-3 font-bold text-white">{ann.fiscalYear}</td>
                        <td className="py-2 px-3 text-right text-slate-200">{fmtCompactMoney(ann.revenue)}</td>
                        <td className="py-2 px-3 text-right text-emerald-400">{fmtCompactMoney(ann.netIncome)}</td>
                        <td className="py-2 px-3 text-right text-purple-300">{fmtCompactMoney(ann.freeCashFlow)}</td>
                        <td className="py-2 pl-3 text-right text-slate-300">
                          {ann.eps !== null ? `$${ann.eps.toFixed(2)}` : 'N/A'} / {ann.netMarginPct !== null ? `${ann.netMarginPct.toFixed(1)}%` : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 text-[11px] text-slate-500 space-y-1">
                  <p>Sources: {primary.dataSources.join(' • ')}</p>
                  <p>{primary.unavailableNotes.forwardPE}</p>
                </div>
              </div>
            </div>
          )}
        </>
      ) : data ? (
        <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-white">No fundamental records found for the selected tickers.</p>
          <p className="text-xs text-slate-400">Try a valid US-listed equity or ETF ticker such as AAPL, MSFT, NVDA, or SPY.</p>
        </div>
      ) : null}
    </div>
  );
};
