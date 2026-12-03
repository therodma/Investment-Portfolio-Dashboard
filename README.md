# Portfolio Intelligence Dashboard

> 🌐 **Live Demo:** [https://ais-pre-l7twyehgmtb54sdiprh54c-263800642829.us-east5.run.app](https://ais-pre-l7twyehgmtb54sdiprh54c-263800642829.us-east5.run.app)  
> 📘 **Interactive API Docs:** `/api/docs` (OpenAPI 3.0.3 JSON at `/api/openapi.json`)

An institutional-grade **Quantitative Portfolio Analytics, Financial Engineering & Equity Research Platform** built with React 19, TypeScript, Express, Python 3.11, and Google Gemini AI.

---

## Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ React 19 + TypeScript + Recharts + Tailwind v4 Institutional Workspace  │
│ (11 Modules: Overview, Performance, Risk, Benchmarks, Diversification,  │
│  Optimization, Backtesting, Monte Carlo, Scenarios, Research, AI Brief) │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ REST / JSON (+ Bearer Auth)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Express API Server (server.ts + server/modules/quantRoutes.ts)          │
│  ├─ Auth & Ownership Isolation (users, portfolios, ledger transactions) │
│  ├─ Live Market Feed & Treasury Rf (^IRX) with 15–30 min TTL cache      │
│  ├─ Audited SEC EDGAR XBRL Fundamentals (companyfacts CIK API)          │
│  ├─ Gemini AI Synthesis grounded strictly in deterministic outputs      │
│  └─ pythonBridge.ts (JSON stdin/stdout RPC + SHA-256 LRU/TTL cache)     │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ Child-process IPC (JSON)
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ Python 3.11 Quantitative Analytics Engine (/quant_engine)               │
│  ├─ data_processing.py    (trading-day alignment, covariance, Cholesky) │
│  ├─ portfolio_analytics.py (TWR, XIRR MWR, CAGR, HHI, attribution)      │
│  ├─ risk_metrics.py        (Vol, Sharpe, Sortino, Treynor, VaR/CVaR)    │
│  ├─ benchmark.py           (aligned indices, rolling Beta/Alpha/TE)     │
│  ├─ diversification.py     (correlation matrix, MCR/CCR risk budgets)   │
│  ├─ optimization.py        (Min-Var, Max-Sharpe, Risk Parity, Frontier) │
│  ├─ backtesting.py         (look-ahead-free engine, bps costs, divs)    │
│  ├─ monte_carlo.py         (1k–10k Cholesky-correlated GBM paths)       │
│  └─ scenario_analysis.py   (macro presets, custom shocks, 2008/20/22)   │
└─────────────────────────────────────────────────────────────────────────┘
```

*(Note: Containerized PostgreSQL DDL is provided in `db/schema.sql` and `docker-compose.yml` alongside the embedded JSON persistence store in `server/db.ts` for zero-dependency single-container execution.)*

---

## Quantitative Modules & Capabilities

1. **Portfolio Overview & Transaction Ledger**: Real-time position valuation, allocation charts, holdings CRUD, plus dated `BUY`, `SELL`, `DEPOSIT`, `WITHDRAWAL`, `DIVIDEND`, and `SPLIT` ledger tracking.
2. **Quantitative Performance Analytics (`/api/quant/performance`)**: Cumulative return, daily/monthly/annualized returns, CAGR, Time-Weighted Return (TWR), Money-Weighted Return (XIRR via Newton-Raphson + bisection fallback), dividend income/yield, sector exposure, Herfindahl-Hirschman Index (HHI), and effective holdings ($1 / \sum w_i^2$).
3. **Portfolio Risk Management (`/api/quant/risk`)**: Annualized volatility, daily/monthly std dev, downside deviation, Sharpe, Sortino, Treynor, Maximum Drawdown (peak/trough/recovery), OLS Beta, Jensen's Alpha, Historical & Parametric VaR and CVaR (90%/95%/99%), Tracking Error, and Information Ratio using live US 13-Week Treasury Bill yield (`^IRX`) or user override.
4. **Benchmark Comparison (`/api/quant/benchmark`)**: Aligned trading-date comparisons against S&P 500 (`SPY`), Nasdaq-100 (`QQQ`), Dow Jones (`DIA`), Russell 2000 (`IWM`), Total US Stock Market (`VTI`), or any custom ticker, with 63-day rolling Beta/Tracking Error and Up/Down Capture Ratios.
5. **Correlation & Diversification (`/api/quant/diversification`)**: Pairwise Pearson correlation heatmap, annualized covariance matrix, 63-day rolling correlation regimes, Euler Marginal/Component/Percentage Risk Contributions (MCR/CCR/PRC), Diversification Ratio, and highly correlated pair warnings.
6. **Modern Portfolio Theory & Optimization (`/api/quant/optimize`)**: Long-only constrained Minimum Variance, Maximum Sharpe Ratio, Equal-Weight (1/N), Equal Risk Contribution (Risk Parity), 26-point Efficient Frontier, individual position weight caps, and advisory rebalancing deltas (read-only; no automatic trade execution).
7. **Historical Strategy Backtesting (`/api/quant/backtest`)**: Look-ahead-bias-free simulation supporting Buy-and-Hold, Monthly/Quarterly/Annual rebalancing, recurring monthly contributions, transaction costs (bps), corporate dividend reinvestment, turnover tracking, and survivorship-bias disclosures.
8. **Monte Carlo Simulation (`/api/quant/monte-carlo`)**: Multivariate Cholesky-correlated Geometric Brownian Motion simulator supporting 1,000, 5,000, and 10,000 paths, reproducible seeds, inflation adjustment, fan chart percentiles (5th–95th), terminal wealth histogram, and financial goal / loss probabilities.
9. **Scenario Analysis & Stress Testing (`/api/quant/scenario`)**: Preset macro shocks, custom ticker/sector/market shocks explicitly labeled as Direct vs. Beta-Implied, plus observed historical crisis replays (2008 GFC, 2020 COVID-19 Crash, 2022 Bear Market).
10. **Institutional Equity Research (`/api/research/fundamentals`)**: Live valuation and audited US GAAP fundamentals from SEC EDGAR XBRL (`companyfacts` API) covering Trailing P/E, P/S, P/B, EV/EBITDA, YoY growth, ROE, ROIC, margins, FCF, Debt/Equity, payout ratio, 5-year annual tables, and peer comparisons. Forward consensus metrics (`Forward P/E`, `PEG`) are transparently flagged as `Unavailable` when not provided by free feeds.
11. **AI Quantitative Synthesis (`/api/quant/ai-report`)**: Server-side Gemini (`gemini-4-hydrogen`) synthesis grounded exclusively in verified Python engine outputs, with deterministic narrative fallback when `GEMINI_API_KEY` is unset.

---

## Verified Test & Benchmark Results

- **Python Quantitative Engine Suite (`python3 -m unittest discover -s tests -v`)**: **12 / 12 passed** in `1.93s` (validating XIRR, HHI, drawdown peak/trough/recovery, 1.5x Beta OLS regression, VaR/CVaR bounds, Euler risk decomposition $\sum PRC_i = 100\%$, capped simplex constraints, look-ahead-free backtest + dividend reinvestment, Monte Carlo seed determinism, scenario shocks, and empty/zero-vol edge cases).
- **Reproducible Performance Benchmarks (`python3 scripts/benchmark_quant.py`)**:
  - `5 assets (504d)`: Correlation/MCR `30.52 ms` | MPT Frontier `249.30 ms` | Backtest `8.75 ms`
  - `20 assets (504d)`: Correlation/MCR `97.92 ms` | MPT Frontier `4,248.89 ms` | Backtest `15.98 ms`
  - `50 assets (504d)`: Correlation/MCR `442.05 ms` | MPT Frontier `14,429.45 ms` | Backtest `35.86 ms`
  - `Monte Carlo (5 assets, 10Y)`: 1,000 paths `830.63 ms` | 5,000 paths `4,180.51 ms` | 10,000 paths `2,801.82 ms` (quarterly steps)

See [docs/QUANT_METHODOLOGIES.md](docs/QUANT_METHODOLOGIES.md) for complete formulas and model limitations.

---

## Quick Start

```bash
# Install Node dependencies
npm install

# Configure environment (.env.example -> .env)
cp .env.example .env

# Run Python quantitative unit tests & benchmarks
python3 -m unittest discover -s tests -v
python3 scripts/benchmark_quant.py

# Start full-stack dev server (port 3000)
npm run dev

# Build and start production server
npm run build
npm start
```

Or run containerized with PostgreSQL:

```bash
docker compose up --build
```

---

## License

MIT License. Educational & quantitative analytics platform — not personalized financial advice.
