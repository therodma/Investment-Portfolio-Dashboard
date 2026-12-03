# Quantitative Financial Engineering Methodologies & Disclosures

This document specifies the exact mathematical formulations, numerical algorithms, data alignment rules, and model limitations implemented in `/quant_engine`.

---

## 1. Data Alignment & Return Construction (`data_processing.py`)

- **Trading-Day Alignment**: Asset and benchmark series are intersected by `YYYY-MM-DD` trading dates across all active securities. Any sporadic missing internal bar after the series intersection start is forward-filled from the prior close and counted in `missingObservationsHandled` inside response metadata.
- **Total Return vs. Price Return**:
  - Portfolio, Risk, Benchmark, Correlation, and MPT modules default to Yahoo Finance `adjClose` (split- and dividend-adjusted total return).
  - Historical Backtesting aligns split-adjusted `close` and models explicit corporate dividend cash flows from `events=div` on each ex-dividend date so users can toggle `reinvestDividends` cleanly.
- **Daily Simple Return**:
  $$r_t = \frac{P_t - P_{t-1}}{P_{t-1}}$$
- **Annualization Factor**: $252$ US equity trading days per year.

---

## 2. Portfolio Performance & Concentration (`portfolio_analytics.py`)

- **Time-Weighted Return (TWR)**:
  $$R_{\text{TWR}} = \prod_{t=1}^{T} (1 + r_{p,t}) - 1, \quad \text{CAGR} = (1 + R_{\text{TWR}})^{252 / T} - 1$$
- **Money-Weighted Return (XIRR)**: Solves for annualized internal rate of return $r$ satisfying:
  $$\sum_{k=0}^{K} \frac{CF_k}{(1 + r)^{(d_k - d_0)/365}} = 0$$
  where buys/deposits are negative outflows, sells/withdrawals/dividends are positive inflows, and current market valuation is the terminal inflow. Uses Newton-Raphson with multi-seed initialization and bisection fallback on $(-0.95, 5.0]$.
- **Herfindahl-Hirschman Index (HHI)**:
  $$\text{HHI} = \sum_{i=1}^{N} (100 \cdot w_i)^2 \in [0, 10000], \quad N_{\text{eff}} = \frac{1}{\sum_{i=1}^{N} w_i^2}$$
  Normalized HHI: $\frac{\text{HHI}/10000 - 1/N}{1 - 1/N}$ for $N > 1$.

---

## 3. Risk Management (`risk_metrics.py`)

Let $r_f^{(d)} = (1 + R_f)^{1/252} - 1$:
- **Annualized Volatility**: $\sigma_p = \sqrt{\frac{1}{T-1}\sum (r_{p,t} - \bar{r}_p)^2} \cdot \sqrt{252}$
- **Downside Deviation**: $\sigma_d = \sqrt{\frac{1}{T}\sum \min(0, r_{p,t} - r_f^{(d)})^2} \cdot \sqrt{252}$
- **Sharpe Ratio**: $\frac{\bar{r}_p \cdot 252 - R_f}{\sigma_p}$
- **Sortino Ratio**: $\frac{\bar{r}_p \cdot 252 - R_f}{\sigma_d}$
- **OLS Beta & Jensen's Alpha**:
  $$\beta_p = \frac{\text{Cov}(r_p, r_b)}{\text{Var}(r_b)}, \quad \alpha_J = \bar{r}_p \cdot 252 - \left[R_f + \beta_p (\bar{r}_b \cdot 252 - R_f)\right]$$
- **Treynor Ratio**: $\frac{\bar{r}_p \cdot 252 - R_f}{\beta_p}$
- **Maximum Drawdown**: $\min_t \left(\frac{E_t}{\max_{s \le t} E_s} - 1\right)$ with exact peak, trough, and full recovery date detection.
- **Value at Risk (VaR) & Conditional VaR (CVaR)** at confidence $c \in \{0.90, 0.95, 0.99\}$:
  - *Historical VaR*: $-\text{Quantile}_{1-c}(r_p)$; *Historical CVaR*: $-\text{Mean}(r_p \le -\text{VaR}_{\text{hist}})$.
  - *Parametric (Gaussian) VaR*: $-(\mu_d + z_{1-c} \sigma_d)$; *Parametric CVaR*: $-\mu_d + \sigma_d \frac{\phi(z_{1-c})}{1 - c}$.
- **Tracking Error & Information Ratio**:
  $$\text{TE} = \text{Std}(r_p - r_b)\cdot \sqrt{252}, \quad \text{IR} = \frac{(\bar{r}_p - \bar{r}_b)\cdot 252}{\text{TE}}$$

---

## 4. Diversification & Euler Risk Budgeting (`diversification.py`)

Using annualized covariance $\Sigma$:
$$\sigma_p = \sqrt{w^T \Sigma w}, \quad \text{MCR}_i = \frac{(\Sigma w)_i}{\sigma_p}, \quad \text{CCR}_i = w_i \cdot \text{MCR}_i, \quad \text{PRC}_i = \frac{\text{CCR}_i}{\sigma_p} \times 100\%$$
By Euler's homogeneous function theorem, $\sum_{i=1}^N \text{CCR}_i = \sigma_p$ and $\sum_{i=1}^N \text{PRC}_i = 100\%$.
Diversification Ratio: $\frac{\sum w_i \sigma_i}{\sigma_p}$.

---

## 5. Optimization (`optimization.py`)

- **Simplex Cap Constraint**: Exact Euclidean projection onto $\{w : \sum w_i = 1, 0 \le w_i \le w_{\max}\}$ via monotonic Lagrange multiplier bisection.
- **Mean-Variance Frontier**: Projected gradient descent minimizing $\frac{\lambda}{2} w^T \Sigma w - w^T \mu$ across 26 log-spaced $\lambda$ values with warm starts.
- **Maximum Sharpe**: Solves tangential Sharpe maximization with grid + local refinement over capped simplex.
- **Risk Parity (Equal Risk Contribution)**: Damped Roncalli/Maillard fixed-point update equalizing $w_i (\Sigma w)_i = \frac{1}{N} w^T \Sigma w$.

---

## 6. Look-Ahead-Bias-Free Backtesting & Correlated Monte Carlo

- **Backtesting (`backtesting.py`)**: At rebalance day $t$, strategy optimization strategies (`min_variance`, `max_sharpe`, `risk_parity`) estimate moments **strictly from $[0, t-1]$** trailing returns (`>= 40` days warmup), deduct proportional turnover transaction fees in basis points, and model recurring cash contributions and optional dividend reinvestment.
  - **Survivorship Bias Disclosure**: Analyzing currently held tickers backward ignores delisted/bankrupt securities that existed historically. Backtest start dates are automatically bounded by the newest asset's IPO/listing intersection.
- **Monte Carlo (`monte_carlo.py`)**: Uses Lower Triangular Cholesky factorization $L$ of annualized covariance $\Sigma$ ($L L^T = \Sigma + \epsilon I$) so simulated asset log-returns share empirical cross-asset correlations:
  $$S_{i, t+\Delta t} = S_{i, t} \exp\left(\left(\mu_i - \frac{1}{2}\sigma_i^2\right)\Delta t + (L Z)_i \sqrt{\Delta t}\right)$$
  with deterministic Mersenne Twister seeds (`random.Random(seed)`). Simulated paths are hypothetical statistical distributions and not guarantees of future returns.
