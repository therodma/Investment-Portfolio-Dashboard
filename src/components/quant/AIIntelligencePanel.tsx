import React, { useState } from 'react';
import { api } from '../../services/api';
import { AIQuantReportResponse, AnalysisPeriod, Portfolio } from '../../types';
import { Sparkles, RefreshCw, CheckCircle2, ShieldAlert } from 'lucide-react';
import {
  BenchmarkSelector,
  PeriodSelector,
  QuantEmptyActionProps,
  QuantEmptyState,
  QuantErrorState,
  QuantLoadingState,
} from './QuantShared';

export const AIIntelligencePanel: React.FC<{ portfolio: Portfolio } & QuantEmptyActionProps> = ({
  portfolio,
  onAddHolding,
  onLoadStarterPortfolio,
  loadingStarter,
  onBackToOverview,
}) => {
  const [period, setPeriod] = useState<AnalysisPeriod>('1Y');
  const [benchmark, setBenchmark] = useState<string>('SPY');
  const [report, setReport] = useState<AIQuantReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    if (!portfolio || portfolio.holdings.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.generateAIQuantReport(portfolio.id, period, benchmark);
      setReport(res);
    } catch (err: any) {
      setError(err.message || 'Failed to generate AI quantitative report.');
    } finally {
      setLoading(false);
    }
  };

  if (portfolio.holdings.length === 0) {
    return (
      <QuantEmptyState
        title="No Holdings for Quantitative AI Synthesis"
        description="Add portfolio positions to synthesize deterministic return, risk, correlation, optimization, Monte Carlo, and stress test outputs."
        onAddHolding={onAddHolding}
        onLoadStarterPortfolio={onLoadStarterPortfolio}
        loadingStarter={loadingStarter}
        onBackToOverview={onBackToOverview}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">AI-Powered Quantitative Intelligence Brief</h2>
            <p className="text-xs text-slate-400">
              Synthesizes real Python backend analytics without fabricating external numbers or estimates
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <PeriodSelector value={period} onChange={setPeriod} />
          <BenchmarkSelector value={benchmark} onChange={setBenchmark} />
          <button
            type="button"
            onClick={generate}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{report ? 'Regenerate Brief' : 'Generate Quant Brief'}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <QuantLoadingState message="Computing full quantitative pipeline & synthesizing institutional research brief..." />
      ) : error ? (
        <QuantErrorState error={error} onRetry={generate} />
      ) : !report ? (
        <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">
            Click <strong>Generate Quant Brief</strong> to execute performance, risk, benchmark, correlation, MPT optimization, Monte Carlo, and stress test models and synthesize a comprehensive research brief.
          </p>
          <button
            type="button"
            onClick={generate}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Run Full Quantitative Synthesis
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Executive Summary</h3>
                <span className="text-[11px] font-mono text-blue-400">{report.modelUsed}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{report.executiveSummary}</p>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-white">Performance & Concentration Attribution</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{report.performanceAnalysis}</p>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-white">Risk Profile & Stress Sensitivity</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{report.riskAssessment}</p>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-white">Diversification & Risk Budgeting</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{report.diversificationAndCorrelation}</p>
            </div>

            <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2">
              <h3 className="text-sm font-semibold text-white">Optimization & Monte Carlo Commentary</h3>
              <p className="text-xs text-slate-300 leading-relaxed">{report.optimizationAndSimulationCommentary}</p>
            </div>

            {report.actionableConsiderations.length > 0 && (
              <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 space-y-2.5">
                <h3 className="text-sm font-semibold text-white">Objective Risk-Management Observations</h3>
                <ul className="space-y-2">
                  {report.actionableConsiderations.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                      <span>{c}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex items-start gap-2.5 text-xs text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{report.disclaimer}</span>
            </div>
          </div>

          {/* Grounded Deterministic Snapshot Sidebar */}
          <div className="bg-[#0f0f12] border border-white/10 rounded-xl p-5 h-fit space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Verified Deterministic Snapshot
            </h3>
            <div className="divide-y divide-white/5 text-xs font-mono tabular-nums">
              {Object.entries(report.deterministicSnapshotUsed)
                .filter(([, v]) => typeof v !== 'object')
                .map(([k, v]) => (
                  <div key={k} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-400 truncate">{k}</span>
                    <span className="text-slate-100 font-semibold">{String(v ?? 'N/A')}</span>
                  </div>
                ))}
            </div>
            <p className="text-[11px] text-slate-500">Generated at {new Date(report.generatedAt).toLocaleString()}</p>
          </div>
        </div>
      )}
    </div>
  );
};
