"""Correlated Multivariate Monte Carlo Portfolio Simulation Engine."""

from __future__ import annotations

import math
import random
import time
from typing import Dict, List

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    cholesky_decomposition,
    compute_covariance_matrix,
    mean,
    quad_form,
    quantile,
)
from .portfolio_analytics import build_portfolio_return_series


def run_monte_carlo(payload: dict) -> dict:
    t0 = time.perf_counter()
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    initial_value: float = max(1.0, float(payload.get("initialValue", 10000.0)))
    horizon_years: int = max(1, min(50, int(payload.get("horizonYears", 10))))
    simulations: int = int(payload.get("simulations", 1000))
    if simulations not in (1000, 5000, 10000):
        simulations = max(100, min(10000, simulations))
    monthly_contrib: float = max(0.0, float(payload.get("monthlyContribution", 0.0)))
    exp_ret_override = payload.get("expectedReturnOverridePct")
    vol_override = payload.get("volatilityOverridePct")
    inflation_pct: float = float(payload.get("inflationRatePct", 2.5))
    goal_amount: float = max(0.0, float(payload.get("goalAmount", initial_value * 2.0)))
    seed: int = int(payload.get("seed", 42))
    adjust_inflation: bool = bool(payload.get("adjustForInflation", False))

    dates, _, asset_returns, weights, _ = build_portfolio_return_series(holdings, series_map)
    tickers = list(weights.keys())

    # Compute asset expected returns & cross-asset covariance matrix
    if tickers and len(dates) >= 5:
        ret_mat = [asset_returns[t] for t in tickers]
        w_vec = [weights[t] for t in tickers]
        cov_ann = compute_covariance_matrix(ret_mat, annualize=True)
        mu_vec = [mean(r) * TRADING_DAYS_PER_YEAR for r in ret_mat]
        hist_port_mu = sum(w * m for w, m in zip(w_vec, mu_vec))
        hist_port_var = max(1e-8, quad_form(w_vec, cov_ann))
        hist_port_vol = math.sqrt(hist_port_var)
    else:
        tickers = ["PORTFOLIO"]
        w_vec = [1.0]
        hist_port_mu = 0.08
        hist_port_vol = 0.15
        cov_ann = [[hist_port_vol ** 2]]
        mu_vec = [hist_port_mu]

    # Apply user overrides while preserving cross-asset correlation structure
    target_mu = (float(exp_ret_override) / 100.0) if exp_ret_override is not None else hist_port_mu
    target_vol = (float(vol_override) / 100.0) if vol_override is not None else hist_port_vol
    target_mu = max(-0.50, min(0.60, target_mu))
    target_vol = max(0.0001, min(1.00, target_vol))

    # Scale asset covariance matrix & means to match target_vol / target_mu if overridden
    scale_vol = (target_vol / hist_port_vol) if hist_port_vol > 1e-8 else 1.0
    mu_shift = target_mu - hist_port_mu
    adj_cov_ann = [
        [cov_ann[i][j] * (scale_vol ** 2) for j in range(len(tickers))]
        for i in range(len(tickers))
    ]
    adj_mu_vec = [mu_vec[i] + mu_shift for i in range(len(tickers))]

    # Cholesky decomposition of annualized cross-asset covariance matrix
    L_ann = cholesky_decomposition(adj_cov_ann)
    n_assets = len(tickers)

    # Use monthly steps for <= 4,000 paths and quarterly steps for 5,000-10,000 paths with identical
    # Cholesky-correlated multi-asset GBM + periodic rebalancing so distributions stay consistent across all N.
    steps_per_year = 12 if (simulations * horizon_years * n_assets) <= 250_000 else 4
    total_steps = horizon_years * steps_per_year
    dt = 1.0 / steps_per_year
    sqrt_dt = math.sqrt(dt)
    step_contrib = monthly_contrib * (12.0 / steps_per_year)
    inf_step = (1.0 + inflation_pct / 100.0) ** dt

    rng = random.Random(seed)
    gauss = rng.gauss
    exp = math.exp

    # Precompute per-asset GBM log-drift and scaled Cholesky step matrix
    asset_drifts = [
        (adj_mu_vec[i] - 0.5 * adj_cov_ann[i][i]) * dt
        for i in range(n_assets)
    ]
    L_step = [
        [L_ann[i][j] * sqrt_dt for j in range(i + 1)]
        for i in range(n_assets)
    ]

    yearly_values: List[List[float]] = [[] for _ in range(horizon_years + 1)]
    sample_paths_raw: List[List[float]] = [[] for _ in range(min(15, simulations))]

    for sim_idx in range(simulations):
        cur_total = initial_value
        yearly_values[0].append(cur_total)
        if sim_idx < 15:
            sample_paths_raw[sim_idx].append(round(cur_total, 2))

        for step in range(1, total_steps + 1):
            z = [gauss(0.0, 1.0) for _ in range(n_assets)]
            # Rebalanced multi-asset correlated return using Cholesky covariance shocks
            new_total = 0.0
            for i in range(n_assets):
                row_l = L_step[i]
                shock = 0.0
                for j in range(i + 1):
                    shock += row_l[j] * z[j]
                new_total += (cur_total * w_vec[i]) * exp(asset_drifts[i] + shock)
            cur_total = new_total + step_contrib

            if adjust_inflation:
                cur_total /= inf_step

            if step % steps_per_year == 0:
                yr = step // steps_per_year
                yearly_values[yr].append(cur_total)
                if sim_idx < 15:
                    sample_paths_raw[sim_idx].append(round(cur_total, 2))

    # Compute percentiles per year
    fan_chart = []
    for yr in range(horizon_years + 1):
        arr = sorted(yearly_values[yr])
        contribs = initial_value + monthly_contrib * 12 * yr
        if adjust_inflation and yr > 0:
            contribs = contribs / ((1.0 + inflation_pct / 100.0) ** yr)
        fan_chart.append({
            "year": yr,
            "label": "Now" if yr == 0 else f"Yr {yr}",
            "p5": round(quantile(arr, 0.05), 2),
            "p25": round(quantile(arr, 0.25), 2),
            "p50": round(quantile(arr, 0.50), 2),
            "p75": round(quantile(arr, 0.75), 2),
            "p95": round(quantile(arr, 0.95), 2),
            "contributions": round(contribs, 2),
        })

    terminal_sorted = sorted(yearly_values[-1])
    total_contributed = initial_value + monthly_contrib * 12 * horizon_years
    goal_hits = sum(1 for v in terminal_sorted if v >= goal_amount)
    loss_hits = sum(1 for v in terminal_sorted if v < total_contributed)

    # Sample trajectories formatted for Recharts
    sample_paths = []
    for yr in range(horizon_years + 1):
        row: Dict[str, float] = {"year": yr}
        for s_i in range(len(sample_paths_raw)):
            row[f"path{s_i + 1}"] = sample_paths_raw[s_i][yr]
        sample_paths.append(row)

    # Terminal distribution histogram (clipped at p1..p99 for readable bins)
    lo_edge = quantile(terminal_sorted, 0.01)
    hi_edge = quantile(terminal_sorted, 0.99)
    span = max(100.0, hi_edge - lo_edge)
    n_bins = 18
    bin_w = span / n_bins
    histogram = []
    for b in range(n_bins):
        b_lo = lo_edge + b * bin_w
        b_hi = b_lo + bin_w
        if b == 0:
            cnt = sum(1 for v in terminal_sorted if v < b_hi)
        elif b == n_bins - 1:
            cnt = sum(1 for v in terminal_sorted if v >= b_lo)
        else:
            cnt = sum(1 for v in terminal_sorted if b_lo <= v < b_hi)
        mid = 0.5 * (b_lo + b_hi)
        label = f"${mid / 1000:.0f}k" if mid < 1_000_000 else f"${mid / 1_000_000:.2f}M"
        histogram.append({
            "binLabel": label,
            "count": cnt,
            "pct": round((cnt / simulations) * 100.0, 2),
            "isLoss": mid < total_contributed,
        })

    exec_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    corr_desc = f"Multi-asset Cholesky decomposition across {n_assets} holdings ({steps_per_year} steps/yr)"

    return {
        "summary": {
            "simulations": simulations,
            "horizonYears": horizon_years,
            "totalContributions": round(total_contributed, 2),
            "medianTerminalValue": round(quantile(terminal_sorted, 0.50), 2),
            "meanTerminalValue": round(sum(terminal_sorted) / simulations, 2),
            "bestCaseValue": round(terminal_sorted[-1], 2),
            "worstCaseValue": round(terminal_sorted[0], 2),
            "p5": round(quantile(terminal_sorted, 0.05), 2),
            "p25": round(quantile(terminal_sorted, 0.25), 2),
            "p50": round(quantile(terminal_sorted, 0.50), 2),
            "p75": round(quantile(terminal_sorted, 0.75), 2),
            "p95": round(quantile(terminal_sorted, 0.95), 2),
            "goalProbabilityPct": round((goal_hits / simulations) * 100.0, 2),
            "lossProbabilityPct": round((loss_hits / simulations) * 100.0, 2),
            "assumedPortfolioReturnPct": round(target_mu * 100.0, 2),
            "assumedPortfolioVolatilityPct": round(target_vol * 100.0, 2),
            "correlationMethod": corr_desc,
        },
        "fanChart": fan_chart,
        "samplePaths": sample_paths,
        "histogram": histogram,
        "disclaimer": (
            "Hypothetical Simulation Disclaimer: Monte Carlo projections are statistical simulations based on "
            "geometric Brownian motion with historical or user-specified drift, volatility, and correlation assumptions. "
            "They do not predict or guarantee future market performance."
        ),
        "executionMs": exec_ms,
    }
