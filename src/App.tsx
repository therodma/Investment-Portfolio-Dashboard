import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { api } from './services/api';
import { Holding, Portfolio } from './types';
import { Navbar } from './components/Navbar';
import { MetricCards } from './components/MetricCards';
import { PortfolioCharts } from './components/PortfolioCharts';
import { HoldingsTable } from './components/HoldingsTable';
import { AISummaryCard } from './components/AISummaryCard';
import { StockDetailsModal } from './components/StockDetailsModal';
import { AddHoldingModal } from './components/AddHoldingModal';
import { EditHoldingModal } from './components/EditHoldingModal';
import { StockSearchModal } from './components/StockSearchModal';
import { AuthModal } from './components/AuthModal';
import { TransactionLedgerPanel } from './components/quant/TransactionLedgerPanel';
import { PerformancePanel } from './components/quant/PerformancePanel';
import { RiskAnalyticsPanel } from './components/quant/RiskAnalyticsPanel';
import { DiversificationPanel } from './components/quant/DiversificationPanel';
import { OptimizationPanel } from './components/quant/OptimizationPanel';
import { BacktestPanel } from './components/quant/BacktestPanel';
import { ScenarioPanel } from './components/quant/ScenarioPanel';
import { EquityResearchPanel } from './components/quant/EquityResearchPanel';
import { AIIntelligencePanel } from './components/quant/AIIntelligencePanel';
import { TabFeatureSummary, TabFeatureSummaryItem } from './components/quant/QuantShared';
import {
  Activity,
  AlertCircle,
  BarChart3,
  BookOpen,
  Compass,
  Flame,
  History,
  Layers,
  LayoutDashboard,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';

type WorkspaceSection =
  | 'overview'
  | 'performance'
  | 'risk'
  | 'diversification'
  | 'optimization'
  | 'backtesting'
  | 'scenario'
  | 'research'
  | 'ai_intelligence';

const WORKSPACE_TABS: { id: WorkspaceSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Portfolio Overview', icon: LayoutDashboard },
  { id: 'performance', label: 'Performance Analytics', icon: TrendingUp },
  { id: 'risk', label: 'Risk Analytics', icon: ShieldAlert },
  { id: 'diversification', label: 'Diversification', icon: Activity },
  { id: 'optimization', label: 'Portfolio Optimization', icon: Compass },
  { id: 'backtesting', label: 'Strategy Backtesting', icon: History },
  { id: 'scenario', label: 'Scenario Analysis', icon: Flame },
  { id: 'research', label: 'Equity Research', icon: BookOpen },
  { id: 'ai_intelligence', label: 'AI Intelligence', icon: Sparkles },
];

const TAB_FEATURE_SUMMARIES: Record<WorkspaceSection, TabFeatureSummaryItem> = {
  overview: {
    title: 'Portfolio Overview',
    subtitle: 'Manage positions, cash flows, and live market valuation',
    features: [
      'Track Total Portfolio Value, Gain/Loss, Daily Change, and top/bottom performers',
      'Add, edit, or delete stock and ETF holdings and open detailed stock quote cards',
      'Inspect interactive Allocation, Sector Breakdown, and Value-Over-Time charts',
      'Record Deposits, Withdrawals, Buys, Sells, Dividends, and Stock Splits in the Ledger, plus read focus-specific AI summaries',
    ],
  },
  performance: {
    title: 'Performance Analytics',
    subtitle: 'Deterministic return attribution, dividend yield, and concentration',
    features: [
      'Analyze Cumulative Return, Daily/21-Day Return, CAGR, and Time-Weighted Return (TWR) across 1M–MAX windows',
      'Compute Money-Weighted Return (XIRR) from your dated ledger cash flows and transactions',
      'Measure Herfindahl-Hirschman Index (HHI), effective holdings count, and top-position concentration',
      'Inspect trailing dividend yield, estimated annual income, cumulative growth, monthly return bars, and per-asset attribution',
    ],
  },
  risk: {
    title: 'Risk Analytics',
    subtitle: 'Institutional tail-risk, drawdown, and risk-adjusted ratio modeling',
    features: [
      'Configure analysis horizon, benchmark ticker, VaR confidence level (90%/95%/99%), and custom or live T-Bill risk-free rate',
      'Evaluate Sharpe, Sortino, Treynor, Annualized Volatility, Downside Deviation, Beta, Alpha, Tracking Error, and Information Ratio',
      'Compare empirical Historical VaR & CVaR (Expected Shortfall) against Parametric Gaussian estimates',
      'Explore Historical Underwater Drawdown curves, Daily Return Distribution histograms, and metric explanation tooltips',
    ],
  },
  diversification: {
    title: 'Diversification',
    subtitle: 'Cross-asset correlation matrices, covariance, and risk budgeting',
    features: [
      'Toggle between Pairwise Return Correlation Heatmap and Annualized Covariance Matrix across 1M–MAX windows',
      'Quantify Diversification Benefit (%), Diversification Ratio, and identify highly correlated holding pairs (|r| >= 0.70)',
      'Compare Capital Weight (%) vs. Component Risk Contribution (%) and Marginal/Component Volatility Risk (MCR/CCR)',
      'Monitor Rolling 63-Day Pairwise Correlations to spot changing co-movement regimes',
    ],
  },
  optimization: {
    title: 'Portfolio Optimization',
    subtitle: 'Read-only Modern Portfolio Theory & Risk Parity frontier solver',
    features: [
      'Compare Current Portfolio against Minimum Variance, Maximum Sharpe Ratio, Equal Weight (1/N), and Risk Parity (ERC)',
      'Adjust the Maximum Single-Asset Weight Cap slider and analysis horizon dynamically',
      'Visualize the long-only Efficient Frontier (Volatility vs. Expected Return) with strategy overlays',
      'Review proposed target weights and rebalancing deltas in advisory read-only mode without modifying holdings',
    ],
  },
  backtesting: {
    title: 'Strategy Backtesting',
    subtitle: 'Look-ahead-bias-free historical simulation with realistic friction',
    features: [
      'Backtest Current, Equal Weight, Trailing Min-Variance, Max-Sharpe, Risk Parity, or Custom Target allocations',
      'Configure start/end dates, initial capital, monthly recurring contributions, and Buy & Hold/Monthly/Quarterly/Annual rebalancing',
      'Model transaction costs (bps), toggle ex-dividend reinvestment, and benchmark against major market ETFs',
      'Inspect Strategy Equity vs. Benchmark, Contributed Basis, Drawdown, Turnover, and survivorship bias disclosures',
    ],
  },
  scenario: {
    title: 'Scenario Analysis',
    subtitle: 'Macro shocks, custom sector/ticker stresses, and historical crises',
    features: [
      'Apply preset macro scenarios (Broad Market Correction, Tech Selloff, Rate Hike/Cut, Recession, Volatility Spike)',
      'Build Custom Shocks by setting broad market %, sector overrides %, and individual ticker shocks %',
      'Replay observed historical crises (2020 COVID-19 Crash, 2022 Bear Market, 2008 Global Financial Crisis)',
      'Examine per-holding dollar impact charts and sector stress exposure tables with clear factor vs. shock labeling',
    ],
  },
  research: {
    title: 'Equity Research',
    subtitle: 'Audited SEC EDGAR filings paired with live market valuation',
    features: [
      'Compare any stock or ETF tickers side-by-side and add suggested sector peers in one click',
      'Inspect Trailing P/E, P/S, P/B, EV/EBITDA, YoY Revenue & Earnings Growth, ROE, ROIC, Margins, FCF, Debt/Equity, and Dividend metrics',
      'Visualize 5-Year Audited Revenue, Net Income, and Free Cash Flow trends alongside annual statement summaries',
      'Audit exact data sources and transparent flags whenever forward consensus estimates are unavailable',
    ],
  },
  ai_intelligence: {
    title: 'AI Intelligence',
    subtitle: 'Grounded executive research synthesis from verified Python analytics',
    features: [
      'Select lookback period and reference index, then run the full quantitative analytics pipeline with one click',
      'Generate a structured executive brief covering Performance, Risk, Diversification, Portfolio Optimization, and Stress Testing',
      'Review objective, educational risk-management observations grounded strictly in calculated metrics',
      'Cross-check every cited figure against the Verified Deterministic Snapshot table',
    ],
  },
};

function MainDashboard() {
  const { user, openAuthModal, loginDemo } = useAuth();
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('overview');

  // Modals state
  const [selectedStockTicker, setSelectedStockTicker] = useState<string | null>(null);
  const [addHoldingOpen, setAddHoldingOpen] = useState<boolean>(false);
  const [initialAddTicker, setInitialAddTicker] = useState<string>('');
  const [editingHolding, setEditingHolding] = useState<Holding | null>(null);
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);

  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingStarter, setLoadingStarter] = useState<boolean>(false);
  const [demoLoading, setDemoLoading] = useState<boolean>(false);

  const loadPortfolio = async (fresh: boolean = false) => {
    if (fresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      if (portfolio?.id && fresh) {
        const freshPort = await api.getPortfolioById(portfolio.id, true);
        setPortfolio(freshPort);
      } else {
        const userPorts = await api.getPortfolios();
        if (userPorts && userPorts.length > 0) {
          setPortfolio(userPorts[0]);
        } else {
          setPortfolio(null);
        }
      }
    } catch (err: any) {
      console.error('Error loading portfolio:', err);
      setError('Failed to fetch portfolio data from backend.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadPortfolio();
  }, [user?.id]);

  const handleAddHolding = async (ticker: string, shares: number, purchasePrice: number) => {
    if (!portfolio) return;
    const updated = await api.addHolding(portfolio.id, ticker, shares, purchasePrice);
    setPortfolio(updated);
  };

  const handleUpdateHolding = async (holdingId: string, shares: number, purchasePrice: number) => {
    if (!portfolio) return;
    const updated = await api.updateHolding(portfolio.id, holdingId, shares, purchasePrice);
    setPortfolio(updated);
  };

  const handleDeleteHolding = async (holdingId: string) => {
    if (!portfolio) return;
    const updated = await api.deleteHolding(portfolio.id, holdingId);
    setPortfolio(updated);
  };

  const handleOpenAddHolding = () => {
    if (!user || !portfolio) {
      openAuthModal('login');
      return;
    }
    setInitialAddTicker('');
    setAddHoldingOpen(true);
  };

  const handleLoadStarterPortfolio = async () => {
    if (!portfolio || loadingStarter) return;
    setLoadingStarter(true);
    try {
      const starterPositions: [string, number, number][] = [
        ['AAPL', 15, 175],
        ['MSFT', 8, 365],
        ['NVDA', 20, 92],
        ['SPY', 10, 455],
      ];
      let latestPortfolio = portfolio;
      for (const [ticker, shares, purchasePrice] of starterPositions) {
        latestPortfolio = await api.addHolding(portfolio.id, ticker, shares, purchasePrice);
      }
      setPortfolio(latestPortfolio);
    } catch (err) {
      console.error('Failed to load starter portfolio:', err);
    } finally {
      setLoadingStarter(false);
    }
  };

  const handleDemoLogin = async () => {
    setDemoLoading(true);
    try {
      await loginDemo();
    } finally {
      setDemoLoading(false);
    }
  };

  const openAddWithTicker = (ticker: string) => {
    if (!user || !portfolio) {
      openAuthModal('login');
      return;
    }
    setInitialAddTicker(ticker);
    setAddHoldingOpen(true);
  };

  const scrollToAISummary = () => {
    if (!user || !portfolio) {
      openAuthModal('login');
      return;
    }
    if (activeSection !== 'overview' && activeSection !== 'ai_intelligence') {
      setActiveSection('ai_intelligence');
      return;
    }
    const el = document.getElementById('ai-summary-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      setActiveSection('ai_intelligence');
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Navbar */}
      <Navbar
        onOpenAddHolding={handleOpenAddHolding}
        onOpenSearch={() => setSearchModalOpen(true)}
        onOpenAI={scrollToAISummary}
      />

      {/* Institutional Quantitative Workspace Section Bar */}
      {portfolio && (
        <nav
          aria-label="Quantitative Workspace Sections"
          className="border-b border-white/10 bg-[#0d0d10]/95 backdrop-blur-sm sticky top-16 z-30"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center gap-1.5">
            {WORKSPACE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSection(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {loading ? (
          <div className="py-24 text-center space-y-3">
            <div className="w-10 h-10 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
            <p className="text-xs text-slate-400 font-medium">Fetching portfolio intelligence & market data...</p>
          </div>
        ) : error ? (
          <div className="bg-rose-500/10 border border-rose-500/20 rounded-2xl p-6 text-center text-rose-400 space-y-2 my-8">
            <AlertCircle className="w-8 h-8 mx-auto text-rose-400" />
            <p className="font-semibold text-sm">{error}</p>
            <button
              onClick={() => loadPortfolio()}
              className="px-4 py-2 bg-white/5 border border-white/10 text-slate-200 rounded-xl text-xs hover:bg-white/10 transition-colors cursor-pointer"
            >
              Retry Connection
            </button>
          </div>
        ) : portfolio ? (
          <div>
            {/* Dashboard Title Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
              <div>
                <div className="flex items-center space-x-2">
                  <h1 className="text-2xl font-extrabold tracking-tight text-white">{portfolio.name}</h1>
                  <button
                    onClick={() => loadPortfolio(true)}
                    disabled={refreshing}
                    className="p-1.5 text-slate-400 hover:text-blue-400 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    title="Refresh market prices"
                  >
                    <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-400' : ''}`} />
                  </button>
                </div>
                <p className="text-xs text-slate-400">
                  Real-time market valuation • Updated {new Date(portfolio.updatedAt).toLocaleTimeString()}
                </p>
              </div>
              <a
                href="/api/docs"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 hover:text-blue-400 border border-white/10 px-2.5 py-1.5 rounded-lg self-start sm:self-auto"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>OpenAPI / Swagger Docs</span>
              </a>
            </div>

            <TabFeatureSummary item={TAB_FEATURE_SUMMARIES[activeSection]} />

            {activeSection === 'overview' && (
              <>
                {portfolio.holdings.length === 0 && (
                  <div className="mb-6 bg-blue-950/25 border border-blue-500/25 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="text-sm font-bold text-white">Your portfolio currently has 0 holdings</h2>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Add stock/ETF positions or load a 4-asset starter portfolio to activate Performance Analytics, Risk Analytics, Diversification, Optimization, Backtesting, Scenario Analysis, and AI Intelligence.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={handleOpenAddHolding}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Position</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingStarter}
                        onClick={handleLoadStarterPortfolio}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 text-xs font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Layers className="w-3.5 h-3.5 text-blue-400" />
                        <span>{loadingStarter ? 'Loading Starter Holdings...' : 'Load Starter Portfolio (AAPL, MSFT, NVDA, SPY)'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Feature 3: Metric Summary Cards */}
                <MetricCards portfolio={portfolio} />

                {/* Feature 5: AI Portfolio Summary */}
                <AISummaryCard
                  portfolio={portfolio}
                  onAddHolding={handleOpenAddHolding}
                  onLoadStarterPortfolio={handleLoadStarterPortfolio}
                  loadingStarter={loadingStarter}
                />

                {/* Feature 3: Visual Charts (Allocation, Sector, Value Over Time) */}
                <PortfolioCharts portfolio={portfolio} />

                {/* Feature 2: Portfolio Holdings Table */}
                <HoldingsTable
                  holdings={portfolio.holdings}
                  onSelectStock={(t) => setSelectedStockTicker(t)}
                  onEditHolding={(h) => setEditingHolding(h)}
                  onDeleteHolding={handleDeleteHolding}
                  onOpenAddHolding={() => { setInitialAddTicker(''); setAddHoldingOpen(true); }}
                />

                {/* Cash Flow & Corporate Action Ledger */}
                <TransactionLedgerPanel
                  portfolio={portfolio}
                  onPortfolioUpdated={(updated) => setPortfolio(updated)}
                />
              </>
            )}

            {activeSection === 'performance' && (
              <PerformancePanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'risk' && (
              <RiskAnalyticsPanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'diversification' && (
              <DiversificationPanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'optimization' && (
              <OptimizationPanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'backtesting' && (
              <BacktestPanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'scenario' && (
              <ScenarioPanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
            {activeSection === 'research' && <EquityResearchPanel portfolio={portfolio} />}
            {activeSection === 'ai_intelligence' && (
              <AIIntelligencePanel
                portfolio={portfolio}
                onAddHolding={handleOpenAddHolding}
                onLoadStarterPortfolio={handleLoadStarterPortfolio}
                loadingStarter={loadingStarter}
                onBackToOverview={() => setActiveSection('overview')}
              />
            )}
          </div>
        ) : !user ? (
          <div className="max-w-xl mx-auto my-14 bg-[#0f0f12] border border-white/10 rounded-2xl p-8 text-center space-y-4">
            <h2 className="text-xl font-bold text-white">Institutional Portfolio & Quantitative Analytics</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Sign in to access your saved holdings or explore all 9 analytics tabs—including performance attribution, risk modeling, diversification, MPT optimization, historical backtesting, scenario stress testing, and SEC EDGAR equity research—with the sample Demo Investor portfolio.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="bg-blue-600 hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition-colors"
              >
                Log In / Sign Up
              </button>
              <button
                type="button"
                disabled={demoLoading}
                onClick={handleDemoLogin}
                className="bg-white/5 hover:bg-white/10 border border-white/15 text-slate-100 font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer transition-colors disabled:opacity-50"
              >
                {demoLoading ? 'Loading Demo Account...' : 'Try Demo Investor Portfolio'}
              </button>
            </div>
          </div>
        ) : (
          <div className="py-20 text-center space-y-4">
            <h2 className="text-xl font-bold text-white">No Portfolio Found</h2>
            <p className="text-xs text-slate-400">Reload your account to initialize a portfolio workspace.</p>
            <button
              type="button"
              onClick={() => loadPortfolio(true)}
              className="bg-blue-600 hover:bg-blue-500 text-white font-semibold px-4 py-2 rounded-xl text-xs cursor-pointer"
            >
              Initialize Portfolio
            </button>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-white/5 bg-[#0a0a0b]/80 py-6 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>Portfolio Intelligence Dashboard • Powered by Gemini AI</span>
          <span>Educational & Analytics Tool • Not Financial Advice</span>
        </div>
      </footer>

      {/* Modals */}
      {/* Stock Details Modal */}
      <StockDetailsModal
        ticker={selectedStockTicker}
        onClose={() => setSelectedStockTicker(null)}
        onOpenAddHoldingWithTicker={openAddWithTicker}
      />

      {/* Add Holding Modal */}
      {addHoldingOpen && portfolio && (
        <AddHoldingModal
          portfolioId={portfolio.id}
          initialTicker={initialAddTicker}
          onClose={() => setAddHoldingOpen(false)}
          onSubmit={handleAddHolding}
        />
      )}

      {/* Edit Holding Modal */}
      {editingHolding && portfolio && (
        <EditHoldingModal
          holding={editingHolding}
          onClose={() => setEditingHolding(null)}
          onSubmit={handleUpdateHolding}
        />
      )}

      {/* Stock Search Overlay Modal */}
      {searchModalOpen && (
        <StockSearchModal
          onClose={() => setSearchModalOpen(false)}
          onSelectStock={(t) => setSelectedStockTicker(t)}
          onOpenAddHoldingWithTicker={openAddWithTicker}
        />
      )}

      {/* Authentication Modal */}
      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainDashboard />
    </AuthProvider>
  );
}
