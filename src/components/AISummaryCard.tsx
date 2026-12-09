import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import { AISummaryResponse, Portfolio } from '../types';
import {
  Sparkles,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  PieChart,
  CheckCircle2,
  Plus,
  Layers,
  AlertCircle,
} from 'lucide-react';

type SummaryFocus = 'general' | 'diversification' | 'risk' | 'dividends';

interface AISummaryCardProps {
  portfolio: Portfolio;
  onAddHolding?: () => void;
  onLoadStarterPortfolio?: () => Promise<void> | void;
  loadingStarter?: boolean;
}

export const AISummaryCard: React.FC<AISummaryCardProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [aiData, setAiData] = useState<AISummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeFocus, setActiveFocus] = useState<SummaryFocus>('general');
  const requestIdRef = useRef<number>(0);

  const fetchSummary = async (focusType: SummaryFocus = activeFocus) => {
    if (!portfolio?.id) return;
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const data = await api.getAISummary(portfolio.id, focusType);
      if (reqId === requestIdRef.current) {
        setAiData(data);
      }
    } catch (err: any) {
      console.error('Error fetching AI summary:', err);
      if (reqId === requestIdRef.current) {
        setError(err?.message || 'Unable to load portfolio analysis right now.');
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setActiveFocus('general');
    if (portfolio?.id) {
      fetchSummary('general');
    }
  }, [portfolio.id]);

  useEffect(() => {
    if (portfolio?.id) {
      fetchSummary(activeFocus);
    }
  }, [portfolio.holdings.length, portfolio.updatedAt]);

  const handleFocusChange = (focus: SummaryFocus) => {
    setActiveFocus(focus);
    fetchSummary(focus);
  };

  return (
    <div
      id="ai-summary-section"
      className="bg-gradient-to-br from-blue-950/30 via-[#0f0f12] to-[#0a0a0b] border border-blue-500/20 rounded-2xl p-6 shadow-xl mb-6 relative overflow-hidden backdrop-blur-sm"
    >
      {/* Background Subtle Ambient Glow */}
      <div className="absolute -top-24 -right-24 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none"></div>

      {/* Card Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 border-b border-white/5 pb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 shadow-md">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <h3 className="text-base font-bold text-white tracking-tight">AI Portfolio Intelligence</h3>
              <span className="px-2 py-0.5 text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 rounded-full">
                AI Analytics
              </span>
            </div>
            <p className="text-xs text-slate-400">Plain-English portfolio synthesis & risk analytics</p>
          </div>
        </div>

        {/* Refresh */}
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => fetchSummary(activeFocus)}
            disabled={loading}
            className="p-2 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl transition-all cursor-pointer disabled:opacity-50"
            title="Refresh AI analysis"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Focus Selector Bar */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[
          { id: 'general', label: 'General Summary' },
          { id: 'diversification', label: 'Diversification' },
          { id: 'risk', label: 'Risk Analysis' },
          { id: 'dividends', label: 'Income & Yield' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleFocusChange(item.id as SummaryFocus)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
              activeFocus === item.id
                ? 'bg-blue-600 text-white font-semibold shadow-md shadow-blue-600/20'
                : 'bg-white/5 hover:bg-white/10 text-slate-400 border border-white/10'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content & Indicators */}
      {loading ? (
        <div className="py-8 flex flex-col items-center justify-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-blue-400 font-medium animate-pulse">Analyzing portfolio metrics...</p>
        </div>
      ) : error ? (
        <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-5 text-center space-y-3">
          <AlertCircle className="w-6 h-6 text-rose-400 mx-auto" />
          <p className="text-xs text-rose-300 font-medium">{error}</p>
          <button
            type="button"
            onClick={() => fetchSummary(activeFocus)}
            className="px-3.5 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 rounded-lg cursor-pointer"
          >
            Retry Analysis
          </button>
        </div>
      ) : aiData ? (
        <div className="space-y-5">
          {/* Key Metric Indicators Row when holdings exist */}
          {portfolio.holdings.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white/[0.02] border border-white/5 rounded-xl p-3.5">
              <div className="flex items-center space-x-3">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Diversification Score</p>
                  <p className="text-sm font-bold text-white font-mono">{aiData.diversificationScore} / 100</p>
                </div>
              </div>

              <div className="flex items-center space-x-3 border-t sm:border-t-0 sm:border-l border-white/5 pt-2 sm:pt-0 sm:pl-3">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    aiData.riskLevel === 'High'
                      ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400'
                      : 'bg-blue-500/10 border border-blue-500/20 text-blue-400'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Portfolio Risk Level</p>
                  <p className={`text-sm font-bold font-mono ${aiData.riskLevel === 'High' ? 'text-amber-400' : 'text-blue-400'}`}>
                    {aiData.riskLevel}
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-3 border-t sm:border-t-0 sm:border-l border-white/5 pt-2 sm:pt-0 sm:pl-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0">
                  <PieChart className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Top Concentration</p>
                  <p className="text-sm font-bold text-white font-mono">
                    {aiData.topConcentration.ticker} ({aiData.topConcentration.percentage}%)
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Narrative Summary */}
          <div className="bg-white/[0.02] rounded-xl p-4 border border-white/5">
            <p className="text-sm text-slate-200 leading-relaxed font-sans">{aiData.summary}</p>
          </div>

          {/* Bullet Key Takeaways */}
          {aiData.keyPoints && aiData.keyPoints.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Key Takeaways</h4>
              <ul className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {aiData.keyPoints.map((pt, i) => (
                  <li key={i} className="bg-white/[0.03] border border-white/5 rounded-xl p-3 text-xs text-slate-300 flex items-start space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Quick-Start Actions when portfolio has 0 holdings */}
          {portfolio.holdings.length === 0 && (onAddHolding || onLoadStarterPortfolio) && (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {onAddHolding && (
                <button
                  type="button"
                  onClick={onAddHolding}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Position</span>
                </button>
              )}
              {onLoadStarterPortfolio && (
                <button
                  type="button"
                  disabled={loadingStarter}
                  onClick={onLoadStarterPortfolio}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Layers className="w-3.5 h-3.5 text-blue-400" />
                  <span>{loadingStarter ? 'Loading Starter Holdings...' : 'Load Starter Portfolio (AAPL, MSFT, NVDA, SPY)'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="text-center py-6 text-slate-400 text-xs bg-white/[0.02] border border-white/5 rounded-xl">
          Select any analysis mode above or add stock positions to inspect portfolio metrics.
        </div>
      )}
    </div>
  );
};
