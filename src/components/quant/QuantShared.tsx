import React, { useState } from 'react';
import { AnalysisPeriod, DataFreshnessMeta } from '../../types';
import { AlertCircle, BookOpen, CheckCircle2, ChevronDown, ChevronUp, HelpCircle, Info, Layers, Plus } from 'lucide-react';

export const ANALYSIS_PERIODS: AnalysisPeriod[] = ['1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

export const BENCHMARK_OPTIONS = [
  { ticker: 'SPY', label: 'S&P 500 (SPY ETF)' },
  { ticker: 'QQQ', label: 'Nasdaq-100 (QQQ ETF)' },
  { ticker: 'DIA', label: 'Dow Jones (DIA ETF)' },
  { ticker: 'IWM', label: 'Russell 2000 (IWM ETF)' },
  { ticker: 'VTI', label: 'Total US Market (VTI ETF)' },
];

export function fmtMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return 'N/A';
  const sign = val < 0 ? '-' : '';
  return `${sign}$${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fmtCompactMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return 'Unavailable';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function fmtPct(val: number | null | undefined, showPlus = true, digits = 2): string {
  if (val === null || val === undefined || isNaN(val)) return 'N/A';
  const prefix = showPlus && val > 0 ? '+' : '';
  return `${prefix}${val.toFixed(digits)}%`;
}

export function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val === null || val === undefined || isNaN(val)) return 'N/A';
  return val.toFixed(digits);
}

export const PeriodSelector: React.FC<{
  value: AnalysisPeriod;
  onChange: (p: AnalysisPeriod) => void;
}> = ({ value, onChange }) => (
  <div className="inline-flex items-center bg-[#0f0f12] border border-white/10 rounded-lg p-0.5">
    {ANALYSIS_PERIODS.map((p) => (
      <button
        key={p}
        type="button"
        onClick={() => onChange(p)}
        className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer ${
          value === p
            ? 'bg-blue-600 text-white'
            : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
        }`}
      >
        {p}
      </button>
    ))}
  </div>
);

export const BenchmarkSelector: React.FC<{
  value: string;
  onChange: (ticker: string) => void;
}> = ({ value, onChange }) => {
  const isPreset = BENCHMARK_OPTIONS.some((b) => b.ticker === value);
  const [customInput, setCustomInput] = useState(isPreset ? '' : value);
  const [customMode, setCustomMode] = useState(!isPreset);

  return (
    <div className="flex items-center gap-2">
      <select
        value={customMode ? '__CUSTOM__' : value}
        onChange={(e) => {
          if (e.target.value === '__CUSTOM__') {
            setCustomMode(true);
          } else {
            setCustomMode(false);
            onChange(e.target.value);
          }
        }}
        className="bg-[#0f0f12] border border-white/10 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-blue-500"
      >
        {BENCHMARK_OPTIONS.map((b) => (
          <option key={b.ticker} value={b.ticker}>
            {b.label}
          </option>
        ))}
        <option value="__CUSTOM__">Custom Ticker...</option>
      </select>
      {customMode && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = customInput.trim().toUpperCase();
            if (clean) onChange(clean);
          }}
          className="flex items-center gap-1"
        >
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value.toUpperCase())}
            placeholder="e.g. VOO"
            maxLength={10}
            className="w-24 bg-[#0f0f12] border border-white/10 text-slate-100 text-xs font-mono rounded-lg px-2 py-1.5 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            Apply
          </button>
        </form>
      )}
    </div>
  );
};

export const QuantMetricTile: React.FC<{
  label: string;
  value: string;
  sublabel?: string;
  tooltip?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'accent';
  classification?: string;
}> = ({ label, value, sublabel, tooltip, tone = 'neutral', classification }) => {
  const [showTip, setShowTip] = useState(false);

  const toneClass =
    tone === 'positive'
      ? 'text-emerald-400'
      : tone === 'negative'
      ? 'text-rose-400'
      : tone === 'accent'
      ? 'text-blue-400'
      : 'text-slate-100';

  return (
    <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-4 relative flex flex-col justify-between">
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {classification && (
            <span className="text-[10px] font-mono text-slate-500 border border-white/10 px-1.5 py-0.5 rounded">
              {classification}
            </span>
          )}
          {tooltip && (
            <button
              type="button"
              onMouseEnter={() => setShowTip(true)}
              onMouseLeave={() => setShowTip(false)}
              onClick={() => setShowTip((s) => !s)}
              className="text-slate-500 hover:text-slate-200 cursor-pointer"
              aria-label={`Explain ${label}`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className={`text-xl font-bold font-mono tabular-nums tracking-tight ${toneClass}`}>{value}</div>

      {sublabel && <p className="text-[11px] text-slate-500 mt-1 leading-snug">{sublabel}</p>}

      {showTip && tooltip && (
        <div className="absolute z-30 left-3 right-3 top-10 bg-[#18181d] border border-white/15 rounded-lg p-3 text-xs text-slate-300 shadow-2xl leading-relaxed">
          {tooltip}
        </div>
      )}
    </div>
  );
};

export const DataMetaBanner: React.FC<{ meta?: DataFreshnessMeta | null }> = ({ meta }) => {
  if (!meta) return null;
  return (
    <div className="bg-[#0f0f12] border border-white/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-[11px] text-slate-400">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          <strong className="text-slate-300 font-medium">Feed:</strong> {meta.source}
        </span>
        {meta.startDate && meta.endDate && (
          <span className="font-mono">
            {meta.startDate} → {meta.endDate} ({meta.tradingDaysAligned} trading days)
          </span>
        )}
        {meta.missingObservationsHandled > 0 && (
          <span>{meta.missingObservationsHandled} missing bars forward-filled</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono">
        <span>
          Rf: {meta.riskFreeRateAnnualPct.toFixed(2)}% ({meta.riskFreeRateSource})
        </span>
        {meta.executionMs > 0 && <span>Engine: {meta.executionMs.toFixed(1)} ms</span>}
      </div>
    </div>
  );
};

export const MethodologyBox: React.FC<{
  title?: string;
  summary: string;
  bullets?: string[];
}> = ({ title = 'Methodology, Assumptions & Limitations', summary, bullets = [] }) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="bg-[#0f0f12] border border-white/10 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
          <BookOpen className="w-4 h-4 text-blue-400" />
          <span>{title}</span>
        </div>
        {open ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border-white/5 space-y-2 text-xs text-slate-400 leading-relaxed">
          <p>{summary}</p>
          {bullets.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-slate-400">
              {bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export const QuantLoadingState: React.FC<{ message?: string }> = ({ message = 'Running Python quantitative engine...' }) => (
  <div className="bg-[#0f0f12] border border-white/10 rounded-xl py-16 text-center space-y-3">
    <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
    <p className="text-xs text-slate-400 font-medium">{message}</p>
  </div>
);

export const QuantErrorState: React.FC<{ error: string; onRetry?: () => void }> = ({ error, onRetry }) => (
  <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-6 text-center space-y-3">
    <AlertCircle className="w-7 h-7 text-rose-400 mx-auto" />
    <p className="text-sm text-rose-300 font-medium">{error}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3.5 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 rounded-lg cursor-pointer"
      >
        Retry Calculation
      </button>
    )}
  </div>
);

export interface QuantEmptyActionProps {
  onAddHolding?: () => void;
  onLoadStarterPortfolio?: () => Promise<void> | void;
  loadingStarter?: boolean;
  onBackToOverview?: () => void;
}

export const QuantEmptyState: React.FC<
  { title: string; description: string } & QuantEmptyActionProps
> = ({ title, description, onAddHolding, onLoadStarterPortfolio, loadingStarter, onBackToOverview }) => (
  <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-8 text-center space-y-4">
    <Info className="w-8 h-8 text-blue-400 mx-auto" />
    <div className="space-y-1.5">
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">{description}</p>
    </div>
    {(onAddHolding || onLoadStarterPortfolio || onBackToOverview) && (
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        {onAddHolding && (
          <button
            type="button"
            onClick={onAddHolding}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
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
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
          >
            <Layers className="w-3.5 h-3.5 text-blue-400" />
            <span>{loadingStarter ? 'Loading Starter Holdings...' : 'Load Starter Portfolio (AAPL, MSFT, NVDA, SPY)'}</span>
          </button>
        )}
        {onBackToOverview && (
          <button
            type="button"
            onClick={onBackToOverview}
            className="px-3.5 py-2 text-slate-400 hover:text-slate-200 text-xs font-medium rounded-xl cursor-pointer"
          >
            Back to Overview
          </button>
        )}
      </div>
    )}
  </div>
);

export interface TabFeatureSummaryItem {
  title: string;
  subtitle: string;
  features: string[];
}

export const TabFeatureSummary: React.FC<{ item: TabFeatureSummaryItem }> = ({ item }) => {
  const [expanded, setExpanded] = useState(true);

  return (
    <section
      aria-label={`${item.title} Feature Summary`}
      className="bg-[#0f0f12] border border-white/10 rounded-xl mb-5 overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Info className="w-4 h-4 text-blue-400 shrink-0" />
          <div className="min-w-0">
            <span className="text-xs font-semibold text-white">{item.title} — Features Available</span>
            <span className="hidden sm:inline text-xs text-slate-400 ml-2">• {item.subtitle}</span>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 shrink-0">
          <span>{expanded ? 'Hide' : 'Show'}</span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-3.5 pt-2 border-t border-white/5">
          <p className="text-xs text-slate-400 mb-2.5 sm:hidden">{item.subtitle}</p>
          <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
            {item.features.map((feat, idx) => (
              <li key={idx} className="flex items-start gap-2 text-xs text-slate-300 leading-snug">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>{feat}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
