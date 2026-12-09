import { GoogleGenAI } from '@google/genai';
import {
  AIQuantReportResponse,
  BenchmarkComparisonResponse,
  DiversificationAnalysisResponse,
  MonteCarloResponse,
  Portfolio,
  PortfolioOptimizationResponse,
  QuantPerformanceResponse,
  QuantRiskResponse,
  ScenarioResponse,
} from '../../src/types.js';

let aiClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

export interface QuantSnapshotInput {
  portfolio: Portfolio;
  period: string;
  benchmarkTicker: string;
  performance: QuantPerformanceResponse;
  risk: QuantRiskResponse;
  benchmark: BenchmarkComparisonResponse;
  diversification: DiversificationAnalysisResponse;
  optimization: PortfolioOptimizationResponse;
  monteCarlo: MonteCarloResponse;
  stressScenario: ScenarioResponse;
}

export async function generateAIQuantReport(input: QuantSnapshotInput): Promise<AIQuantReportResponse> {
  const {
    portfolio,
    period,
    benchmarkTicker,
    performance,
    risk,
    benchmark,
    diversification,
    optimization,
    monteCarlo,
    stressScenario,
  } = input;

  const deterministicSnapshot = {
    portfolioName: portfolio.name,
    period,
    benchmark: benchmarkTicker,
    totalValue: performance.summary.totalValue,
    unrealizedGainLossPct: performance.summary.unrealizedGainLossPct,
    periodCumulativeReturnPct: performance.summary.cumulativeReturnPct,
    cagrPct: performance.summary.cagrPct,
    hhi: performance.summary.hhi,
    effectiveHoldings: performance.summary.effectiveHoldings,
    portfolioDividendYieldPct: performance.summary.portfolioDividendYieldPct,
    annualizedVolatilityPct: risk.metrics.annualizedVolatilityPct,
    sharpeRatio: risk.metrics.sharpeRatio,
    sortinoRatio: risk.metrics.sortinoRatio,
    maxDrawdownPct: risk.metrics.maxDrawdownPct,
    beta: risk.metrics.beta,
    jensensAlphaPct: risk.metrics.jensensAlphaPct,
    historicalVar95Pct: risk.metrics.historicalVarPct,
    historicalCvar95Pct: risk.metrics.historicalCvarPct,
    excessReturnVsBenchmarkPct: benchmark.metrics.excessReturnPct,
    trackingErrorPct: benchmark.metrics.trackingErrorPct,
    informationRatio: benchmark.metrics.informationRatio,
    diversificationRatio: diversification.summary.diversificationRatio,
    diversificationBenefitPct: diversification.summary.diversificationBenefitPct,
    avgPairwiseCorrelation: diversification.summary.averagePairwiseCorrelation,
    topRiskContributors: diversification.riskContributions.slice(0, 3),
    highlyCorrelatedPairs: diversification.summary.highlyCorrelatedPairs.slice(0, 3),
    currentSharpeOpt: optimization.current.sharpeRatio,
    maxSharpeOptSharpe: optimization.maxSharpe.sharpeRatio,
    maxSharpeExpectedReturnPct: optimization.maxSharpe.expectedReturnPct,
    maxSharpeVolPct: optimization.maxSharpe.volatilityPct,
    monteCarlo10YrMedian: monteCarlo.summary.medianTerminalValue,
    monteCarlo10YrLossProbPct: monteCarlo.summary.lossProbabilityPct,
    stressTestScenario: stressScenario.scenarioName,
    stressTestImpactPct: stressScenario.percentImpact,
  };

  const disclaimer =
    'Educational & quantitative research report generated strictly from observed historical calculations. Not personalized investment, tax, or legal advice. Past performance and simulated outcomes do not guarantee future returns.';

  const client = getGeminiClient();
  if (client) {
    try {
      const prompt = `
You are an institutional quantitative portfolio analyst preparing an educational research brief.
You MUST ONLY reference the exact verified deterministic numbers provided in the JSON snapshot below.
NEVER invent prices, tickers, P/E ratios, returns, or projections not present in this snapshot.

Verified Quantitative Snapshot:
${JSON.stringify(deterministicSnapshot, null, 2)}

Top Holdings:
${JSON.stringify(performance.assets.map((a) => ({
  ticker: a.ticker,
  weightPct: a.weightPct,
  sector: a.sector,
  periodReturnPct: a.periodReturnPct,
  contributionToReturnPct: a.contributionToReturnPct,
})))}

Output strictly valid JSON matching this schema:
{
  "executiveSummary": "3-4 sentence institutional overview citing total value, cumulative return, Sharpe ratio, HHI concentration, and benchmark comparison.",
  "performanceAnalysis": "Detailed interpretation of cumulative return, CAGR, dividend yield, asset attribution, and concentration (HHI / effective holdings).",
  "riskAssessment": "Detailed interpretation of annualized volatility, Sharpe/Sortino ratios, max drawdown, beta, Jensen's alpha, VaR/CVaR tail risk, and stress test sensitivity.",
  "diversificationAndCorrelation": "Interpretation of diversification benefit, pairwise correlations, highly correlated pairs, and component risk contributions.",
  "optimizationAndSimulationCommentary": "Objective commentary comparing current portfolio against Min-Variance/Max-Sharpe/Risk-Parity efficient frontier weights and 10-year Monte Carlo outcome range, noting parameter estimation uncertainty.",
  "actionableConsiderations": [
    "3 to 5 objective, educational risk-management observations grounded in the numbers above (no buy/sell commands)."
  ]
}
`;
      const modelsToTry = ['gemini-4-hydrogen', 'gemini-2.5-flash'];
      for (const modelName of modelsToTry) {
        try {
          const response = await Promise.race([
            client.models.generateContent({
              model: modelName,
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Gemini timeout (${modelName})`)), 12000)
            ),
          ]);

          const raw = response.text || '';
          const parsed = JSON.parse(raw);

          return {
            executiveSummary: String(parsed.executiveSummary || ''),
            performanceAnalysis: String(parsed.performanceAnalysis || ''),
            riskAssessment: String(parsed.riskAssessment || ''),
            diversificationAndCorrelation: String(parsed.diversificationAndCorrelation || ''),
            optimizationAndSimulationCommentary: String(parsed.optimizationAndSimulationCommentary || ''),
            actionableConsiderations: Array.isArray(parsed.actionableConsiderations)
              ? parsed.actionableConsiderations.map(String)
              : [],
            disclaimer,
            modelUsed: modelName,
            deterministicSnapshotUsed: deterministicSnapshot,
            generatedAt: new Date().toISOString(),
          };
        } catch (modelErr) {
          console.warn(`Gemini Quant Report warning (${modelName}):`, modelErr);
        }
      }
    } catch (err) {
      console.error('Gemini Quant Report error, falling back to deterministic narrative:', err);
    }
  }

  // Deterministic quantitative narrative synthesizer when GEMINI_API_KEY is absent/unavailable
  const topAsset = performance.assets[0];
  const topRisk = diversification.riskContributions[0];
  const cumStr =
    performance.summary.cumulativeReturnPct !== null
      ? `${performance.summary.cumulativeReturnPct >= 0 ? '+' : ''}${performance.summary.cumulativeReturnPct.toFixed(2)}%`
      : 'N/A';
  const sharpeStr = risk.metrics.sharpeRatio !== null ? risk.metrics.sharpeRatio.toFixed(2) : 'N/A';
  const excessStr = `${benchmark.metrics.excessReturnPct >= 0 ? '+' : ''}${benchmark.metrics.excessReturnPct.toFixed(2)}%`;

  const considerations: string[] = [];
  if (performance.summary.hhi > 2500) {
    considerations.push(
      `Portfolio concentration is elevated (HHI ${performance.summary.hhi.toFixed(0)}, equivalent to ${performance.summary.effectiveHoldings.toFixed(1)} equally weighted holdings). Reviewing single-name position caps may reduce idiosyncratic risk.`
    );
  } else {
    considerations.push(
      `Portfolio concentration is moderate-to-diversified (HHI ${performance.summary.hhi.toFixed(0)}, effective holdings ${performance.summary.effectiveHoldings.toFixed(1)}).`
    );
  }

  if (diversification.summary.highlyCorrelatedPairs.length > 0) {
    const pairsList = diversification.summary.highlyCorrelatedPairs
      .slice(0, 2)
      .map((p) => `${p.pair} (${p.correlation.toFixed(2)})`)
      .join(', ');
    considerations.push(
      `High pairwise correlation observed between ${pairsList}; adding low-correlation asset classes could increase the current ${diversification.summary.diversificationBenefitPct.toFixed(1)}% volatility diversification benefit.`
    );
  }

  if (risk.metrics.historicalCvarPct !== null) {
    considerations.push(
      `Tail risk analysis indicates a 95% daily Historical VaR of ${risk.metrics.historicalVarPct?.toFixed(2)}% and CVaR (Expected Shortfall) of ${risk.metrics.historicalCvarPct.toFixed(2)}% ($${risk.metrics.historicalCvarDollars?.toLocaleString()}).`
    );
  }

  if (optimization.maxSharpe.sharpeRatio > optimization.current.sharpeRatio + 0.05) {
    considerations.push(
      `Mean-variance optimization suggests historical Sharpe ratio improves from ${optimization.current.sharpeRatio.toFixed(2)} to ${optimization.maxSharpe.sharpeRatio.toFixed(2)} under constrained long-only rebalancing, subject to sample estimation uncertainty.`
    );
  }

  return {
    executiveSummary: `Over the ${period} analysis window, ${portfolio.name} ($${performance.summary.totalValue.toLocaleString()}) recorded a cumulative return of ${cumStr} versus ${benchmarkTicker}, yielding an excess return of ${excessStr}. Risk-adjusted efficiency stands at a Sharpe ratio of ${sharpeStr} with annualized volatility of ${risk.metrics.annualizedVolatilityPct?.toFixed(2) ?? 'N/A'}% and a portfolio HHI of ${performance.summary.hhi.toFixed(0)}.`,
    performanceAnalysis: `Unrealized P&L stands at $${performance.summary.unrealizedGainLoss.toLocaleString()} (${performance.summary.unrealizedGainLossPct >= 0 ? '+' : ''}${performance.summary.unrealizedGainLossPct.toFixed(2)}%), while trailing estimated dividend yield is ${performance.summary.portfolioDividendYieldPct.toFixed(2)}% ($${performance.summary.estimatedAnnualDividendIncome.toLocaleString()}/yr). ${topAsset ? `The largest position is ${topAsset.ticker} (${topAsset.weightPct.toFixed(1)}% weight), contributing ${topAsset.contributionToReturnPct ?? 0}% to period return.` : ''}`,
    riskAssessment: `Annualized volatility is ${risk.metrics.annualizedVolatilityPct?.toFixed(2) ?? 'N/A'}% with a historical max drawdown of ${risk.metrics.maxDrawdownPct?.toFixed(2) ?? 'N/A'}% (${risk.metrics.maxDrawdownPeakDate ?? 'N/A'} to ${risk.metrics.maxDrawdownTroughDate ?? 'N/A'}). Empirical Beta to ${benchmarkTicker} is ${risk.metrics.beta?.toFixed(2) ?? 'N/A'} with annualized Jensen's Alpha of ${risk.metrics.jensensAlphaPct?.toFixed(2) ?? 'N/A'}%. Under the '${stressScenario.scenarioName}' stress test, portfolio value shifts by ${stressScenario.percentImpact.toFixed(2)}% ($${stressScenario.dollarImpact.toLocaleString()}).`,
    diversificationAndCorrelation: `Cross-asset diversification lowers portfolio volatility by ${diversification.summary.diversificationBenefitPct.toFixed(1)}% compared to the weighted sum of standalone volatilities (Diversification Ratio: ${diversification.summary.diversificationRatio.toFixed(2)}x). Average pairwise return correlation is ${diversification.summary.averagePairwiseCorrelation?.toFixed(2) ?? 'N/A'}.${topRisk ? ` ${topRisk.ticker} accounts for ${topRisk.riskContributionPct.toFixed(1)}% of total portfolio variance risk.` : ''}`,
    optimizationAndSimulationCommentary: `At current weights, modeled historical annualized return is ${optimization.current.expectedReturnPct.toFixed(2)}% at ${optimization.current.volatilityPct.toFixed(2)}% volatility (Sharpe ${optimization.current.sharpeRatio.toFixed(2)}). Across 1,000 correlated Monte Carlo GBM paths over 10 years, median terminal value reaches $${Math.round(monteCarlo.summary.medianTerminalValue).toLocaleString()} (5th–95th percentile range: $${Math.round(monteCarlo.summary.p5).toLocaleString()} to $${Math.round(monteCarlo.summary.p95).toLocaleString()}), with an estimated ${monteCarlo.summary.lossProbabilityPct.toFixed(1)}% probability of ending below contributed capital.`,
    actionableConsiderations: considerations,
    disclaimer,
    modelUsed: 'deterministic-quant-synthesizer',
    deterministicSnapshotUsed: deterministicSnapshot,
    generatedAt: new Date().toISOString(),
  };
}
