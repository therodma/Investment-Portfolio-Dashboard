import {
  AIQuantReportResponse,
  AISummaryResponse,
  AnalysisPeriod,
  AuthResponse,
  BacktestRequest,
  BacktestResponse,
  BenchmarkComparisonResponse,
  DiversificationAnalysisResponse,
  FundamentalMetrics,
  MonteCarloRequest,
  MonteCarloResponse,
  Portfolio,
  PortfolioOptimizationResponse,
  PortfolioTransaction,
  QuantPerformanceResponse,
  QuantRiskResponse,
  ScenarioRequest,
  ScenarioResponse,
  StockDetail,
  TransactionType,
  User,
} from '../types';

const API_BASE = '/api';

function getAuthHeader(): Record<string, string> {
  const token = localStorage.getItem('portfolio_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface AuthApiError extends Error {
  failedAttempts?: number;
  canResetPassword?: boolean;
}

async function parseErrorResponse(res: Response, fallbackMsg: string): Promise<never> {
  let errData: Record<string, any> | null = null;
  try {
    errData = await res.json();
  } catch {
    throw new Error(fallbackMsg);
  }
  const error: AuthApiError = new Error(errData?.error || fallbackMsg);
  if (typeof errData?.failedAttempts === 'number') {
    error.failedAttempts = errData.failedAttempts;
  }
  if (typeof errData?.canResetPassword === 'boolean') {
    error.canResetPassword = errData.canResetPassword;
  }
  throw error;
}

export const api = {
  // Auth Services
  async signup(name: string, email: string, pass: string, profile?: Partial<User>): Promise<AuthResponse> {
    const res = await fetch(`${API_BASE}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password: pass, ...profile }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Signup failed');
    return res.json();
  },

  async login(identifier: string, pass: string): Promise<AuthResponse> {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, email: identifier, password: pass }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Login failed');
    return res.json();
  },

  async resetPassword(identifier: string, newPassword: string): Promise<AuthResponse> {
    const res = await fetch(`${API_BASE}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, newPassword }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Password reset failed');
    return res.json();
  },

  async getCurrentUser(): Promise<User> {
    const res = await fetch(`${API_BASE}/auth/me`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) {
      throw new Error('Not authenticated');
    }
    const data = await res.json();
    return data.user;
  },

  async updateProfile(updates: Partial<User>): Promise<User> {
    const res = await fetch(`${API_BASE}/auth/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify(updates),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to update profile');
    const data = await res.json();
    return data.user;
  },

  // Portfolio Services
  async getPortfolios(): Promise<Portfolio[]> {
    const res = await fetch(`${API_BASE}/portfolios`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) throw new Error('Failed to fetch portfolios');
    return res.json();
  },

  async getPortfolioById(id: string, fresh: boolean = false): Promise<Portfolio> {
    const query = fresh ? '?fresh=true' : '';
    const res = await fetch(`${API_BASE}/portfolios/${id}${query}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to fetch portfolio');
    return res.json();
  },

  async addHolding(portfolioId: string, ticker: string, shares: number, purchasePrice: number): Promise<Portfolio> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/holdings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify({ ticker, shares, purchasePrice }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to add holding');
    return res.json();
  },

  async updateHolding(portfolioId: string, holdingId: string, shares: number, purchasePrice: number): Promise<Portfolio> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/holdings/${holdingId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify({ shares, purchasePrice }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to update holding');
    return res.json();
  },

  async deleteHolding(portfolioId: string, holdingId: string): Promise<Portfolio> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/holdings/${holdingId}`, {
      method: 'DELETE',
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to delete holding');
    return res.json();
  },

  // Transaction Ledger Services
  async getTransactions(portfolioId: string): Promise<PortfolioTransaction[]> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/transactions`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load transactions');
    return res.json();
  },

  async addTransaction(
    portfolioId: string,
    payload: {
      type: TransactionType;
      date: string;
      ticker?: string;
      shares?: number;
      price?: number;
      amount: number;
      splitRatio?: number;
      note?: string;
    }
  ): Promise<{ transaction: PortfolioTransaction; transactions: PortfolioTransaction[]; portfolio: Portfolio }> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to record transaction');
    return res.json();
  },

  async deleteTransaction(portfolioId: string, txId: string): Promise<{ transactions: PortfolioTransaction[] }> {
    const res = await fetch(`${API_BASE}/portfolios/${portfolioId}/transactions/${txId}`, {
      method: 'DELETE',
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to delete transaction');
    return res.json();
  },

  // Stock Market Services
  async searchStocks(query: string): Promise<StockDetail[]> {
    const res = await fetch(`${API_BASE}/stocks/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error('Search failed');
    return res.json();
  },

  async getStockDetail(ticker: string, fresh: boolean = false): Promise<StockDetail> {
    const query = fresh ? '?fresh=true' : '';
    const res = await fetch(`${API_BASE}/stocks/${encodeURIComponent(ticker)}${query}`);
    if (!res.ok) throw new Error('Failed to get stock detail');
    return res.json();
  },

  // AI Summary Service (Preserved Overview Card)
  async getAISummary(portfolioId: string, focus: string = 'general'): Promise<AISummaryResponse> {
    const res = await fetch(`${API_BASE}/ai/summary`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify({ portfolioId, focus }),
    });
    if (!res.ok) throw new Error('Failed to generate AI summary');
    return res.json();
  },

  // Quantitative Portfolio Analytics & Financial Engineering APIs
  async getQuantPerformance(portfolioId: string, period: AnalysisPeriod): Promise<QuantPerformanceResponse> {
    const params = new URLSearchParams({ portfolioId, period });
    const res = await fetch(`${API_BASE}/quant/performance?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load performance analytics');
    return res.json();
  },

  async getQuantRisk(
    portfolioId: string,
    period: AnalysisPeriod,
    benchmark: string,
    confidence: number,
    rfOverride?: number | null
  ): Promise<QuantRiskResponse> {
    const params = new URLSearchParams({
      portfolioId,
      period,
      benchmark,
      confidence: String(confidence),
    });
    if (rfOverride !== undefined && rfOverride !== null) {
      params.set('rf', String(rfOverride));
    }
    const res = await fetch(`${API_BASE}/quant/risk?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load risk analytics');
    return res.json();
  },

  async getBenchmarkComparison(
    portfolioId: string,
    period: AnalysisPeriod,
    benchmark: string
  ): Promise<BenchmarkComparisonResponse> {
    const params = new URLSearchParams({ portfolioId, period, benchmark });
    const res = await fetch(`${API_BASE}/quant/benchmark?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load benchmark comparison');
    return res.json();
  },

  async getDiversificationAnalysis(
    portfolioId: string,
    period: AnalysisPeriod
  ): Promise<DiversificationAnalysisResponse> {
    const params = new URLSearchParams({ portfolioId, period });
    const res = await fetch(`${API_BASE}/quant/diversification?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load diversification analysis');
    return res.json();
  },

  async getPortfolioOptimization(
    portfolioId: string,
    period: AnalysisPeriod,
    maxWeightPct: number
  ): Promise<PortfolioOptimizationResponse> {
    const params = new URLSearchParams({
      portfolioId,
      period,
      maxWeight: String(maxWeightPct),
    });
    const res = await fetch(`${API_BASE}/quant/optimize?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to compute portfolio optimization');
    return res.json();
  },

  async runBacktest(payload: BacktestRequest): Promise<BacktestResponse> {
    const res = await fetch(`${API_BASE}/quant/backtest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return parseErrorResponse(res, 'Backtest execution failed');
    return res.json();
  },

  async runMonteCarlo(payload: MonteCarloRequest): Promise<MonteCarloResponse> {
    const res = await fetch(`${API_BASE}/quant/monte-carlo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return parseErrorResponse(res, 'Monte Carlo simulation failed');
    return res.json();
  },

  async runScenario(payload: ScenarioRequest): Promise<ScenarioResponse> {
    const res = await fetch(`${API_BASE}/quant/scenario`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return parseErrorResponse(res, 'Scenario analysis failed');
    return res.json();
  },

  async getFundamentals(tickers: string[]): Promise<{
    fundamentals: FundamentalMetrics[];
    suggestedPeers: string[];
    fetchedAt: string;
  }> {
    const params = new URLSearchParams({ tickers: tickers.join(',') });
    const res = await fetch(`${API_BASE}/research/fundamentals?${params.toString()}`, {
      headers: getAuthHeader(),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to load equity fundamentals');
    return res.json();
  },

  async generateAIQuantReport(
    portfolioId: string,
    period: AnalysisPeriod,
    benchmark: string
  ): Promise<AIQuantReportResponse> {
    const res = await fetch(`${API_BASE}/quant/ai-report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeader(),
      },
      body: JSON.stringify({ portfolioId, period, benchmark }),
    });
    if (!res.ok) return parseErrorResponse(res, 'Failed to generate AI quantitative report');
    return res.json();
  },
};
