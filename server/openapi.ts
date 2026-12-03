export const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'Portfolio Intelligence Quantitative Analytics API',
    version: '2.0.0',
    description:
      'Institutional quantitative portfolio analytics, risk engineering, Modern Portfolio Theory optimization, look-ahead-bias-free backtesting, correlated Monte Carlo simulation, stress testing, and SEC EDGAR equity research API.',
  },
  servers: [{ url: '/api', description: 'Primary API Server' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Bearer token issued by /api/auth/login or /api/auth/signup',
      },
    },
  },
  paths: {
    '/health': {
      get: { summary: 'Health & readiness probe', responses: { '200': { description: 'Service healthy' } } },
    },
    '/auth/login': {
      post: { summary: 'Authenticate user', responses: { '200': { description: 'JWT/Bearer token + user profile' } } },
    },
    '/auth/signup': {
      post: { summary: 'Create user account', responses: { '200': { description: 'Created user + token' } } },
    },
    '/portfolios': {
      get: { summary: 'List authenticated user portfolios', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Array of portfolios' } } },
    },
    '/portfolios/{id}/transactions': {
      get: { summary: 'List portfolio ledger transactions', responses: { '200': { description: 'Array of PortfolioTransaction records' } } },
      post: { summary: 'Record BUY/SELL/DEPOSIT/WITHDRAWAL/DIVIDEND/SPLIT transaction', responses: { '201': { description: 'Created transaction' } } },
    },
    '/quant/performance': {
      get: {
        summary: 'Quantitative portfolio performance, TWR, MWR/XIRR, CAGR, HHI concentration & attribution',
        parameters: [
          { name: 'portfolioId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'period', in: 'query', schema: { type: 'string', enum: ['1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'MAX'] } },
        ],
        responses: { '200': { description: 'QuantPerformanceResponse' } },
      },
    },
    '/quant/risk': {
      get: {
        summary: 'Portfolio risk engine (Volatility, Sharpe, Sortino, Treynor, Max Drawdown, Beta, Alpha, VaR, CVaR, Tracking Error, Information Ratio)',
        parameters: [
          { name: 'portfolioId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'period', in: 'query', schema: { type: 'string' } },
          { name: 'benchmark', in: 'query', schema: { type: 'string' } },
          { name: 'rf', in: 'query', schema: { type: 'number' } },
          { name: 'confidence', in: 'query', schema: { type: 'number', enum: [0.9, 0.95, 0.99] } },
        ],
        responses: { '200': { description: 'QuantRiskResponse' } },
      },
    },
    '/quant/benchmark': {
      get: {
        summary: 'Aligned benchmark comparison with normalized cumulative curves, rolling beta/alpha & capture ratios',
        parameters: [
          { name: 'portfolioId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'period', in: 'query', schema: { type: 'string' } },
          { name: 'benchmark', in: 'query', schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'BenchmarkComparisonResponse' } },
      },
    },
    '/quant/diversification': {
      get: {
        summary: 'Correlation matrix, covariance matrix, rolling correlations & MCR/CCR/PRC risk contributions',
        parameters: [
          { name: 'portfolioId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'period', in: 'query', schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'DiversificationAnalysisResponse' } },
      },
    },
    '/quant/optimize': {
      get: {
        summary: 'Modern Portfolio Theory optimization (Min-Var, Max-Sharpe, Risk Parity, Equal-Weight & Efficient Frontier)',
        parameters: [
          { name: 'portfolioId', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'period', in: 'query', schema: { type: 'string' } },
          { name: 'maxWeight', in: 'query', schema: { type: 'number' } },
          { name: 'rf', in: 'query', schema: { type: 'number' } },
        ],
        responses: { '200': { description: 'PortfolioOptimizationResponse' } },
      },
    },
    '/quant/backtest': {
      post: {
        summary: 'Run historical look-ahead-bias-free strategy backtest',
        responses: { '200': { description: 'BacktestResponse' } },
      },
    },
    '/quant/monte-carlo': {
      post: {
        summary: 'Run multivariate Cholesky-correlated Monte Carlo GBM simulation (1,000 - 10,000 paths)',
        responses: { '200': { description: 'MonteCarloResponse' } },
      },
    },
    '/quant/scenario': {
      post: {
        summary: 'Run preset macro, custom shock, or historical crisis replay stress test',
        responses: { '200': { description: 'ScenarioResponse' } },
      },
    },
    '/research/fundamentals': {
      get: {
        summary: 'Fetch SEC EDGAR audited GAAP fundamentals and market valuation ratios for one or more tickers',
        parameters: [{ name: 'tickers', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Array of FundamentalMetrics + peer suggestions' } },
      },
    },
    '/quant/ai-report': {
      post: {
        summary: 'Generate structured Gemini educational quant report grounded in deterministic backend metrics',
        responses: { '200': { description: 'AIQuantReportResponse' } },
      },
    },
  },
};

export function renderSwaggerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Portfolio Intelligence API Documentation (OpenAPI 3.0)</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    body { margin: 0; background: #0a0a0b; color: #f8fafc; font-family: system-ui, sans-serif; }
    .swagger-ui .topbar { display: none; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = function() {
      SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
    };
  </script>
</body>
</html>`;
}
