"""Modern Portfolio Theory (MPT), Risk Parity & Efficient Frontier Optimizer."""

from __future__ import annotations

import math
from typing import Dict, List, Sequence, Tuple

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    compute_covariance_matrix,
    mat_vec,
    mean,
    quad_form,
)
from .portfolio_analytics import build_portfolio_return_series


def project_capped_simplex(v: Sequence[float], upper: float = 1.0) -> List[float]:
    """
    Euclidean projection of vector v onto capped simplex:
    { w : sum(w) = 1, 0 <= w_i <= upper }
    Uses exact monotonic root-finding on Lagrange multiplier nu.
    """
    n = len(v)
    if n == 0:
        return []
    u = max(upper, 1.0 / n)  # Ensure feasibility when upper * n < 1
    if u >= 1.0 and n == 1:
        return [1.0]

    lo = min(v) - u - 1.0
    hi = max(v) + 1.0
    for _ in range(70):
        mid = 0.5 * (lo + hi)
        s = sum(min(u, max(0.0, x - mid)) for x in v)
        if s > 1.0:
            lo = mid
        else:
            hi = mid
    nu = 0.5 * (lo + hi)
    w = [min(u, max(0.0, x - nu)) for x in v]
    total = sum(w)
    if total > 0:
        w = [x / total for x in w]
    return w


def portfolio_stats(
    weights: Sequence[float],
    mu_ann: Sequence[float],
    cov_ann: Sequence[List[float]],
    rf_dec: float,
) -> Tuple[float, float, float]:
    """Return (expected_return, volatility, sharpe_ratio)."""
    ret = sum(w * m for w, m in zip(weights, mu_ann))
    var = max(0.0, quad_form(weights, cov_ann))
    vol = math.sqrt(var)
    sharpe = ((ret - rf_dec) / vol) if vol > 1e-9 else 0.0
    return ret, vol, sharpe


def solve_min_variance(
    cov_ann: Sequence[List[float]],
    max_weight: float = 1.0,
    iters: int = 350,
) -> List[float]:
    n = len(cov_ann)
    if n == 0:
        return []
    if n == 1:
        return [1.0]

    u = max(max_weight, 1.0 / n)
    w = [1.0 / n] * n
    # Spectral norm upper bound for step size via trace
    trace = sum(cov_ann[i][i] for i in range(n))
    L = max(1e-6, 2.0 * trace)
    step = 1.0 / L

    for _ in range(iters):
        grad = [2.0 * val for val in mat_vec(cov_ann, w)]
        cand = [w[i] - step * grad[i] for i in range(n)]
        w_next = project_capped_simplex(cand, u)
        if sum(abs(a - b) for a, b in zip(w_next, w)) < 1e-8:
            w = w_next
            break
        w = w_next
    return w


def solve_mean_variance_target(
    mu_ann: Sequence[float],
    cov_ann: Sequence[List[float]],
    risk_aversion: float,
    max_weight: float = 1.0,
    iters: int = 250,
    w_init: Sequence[float] | None = None,
) -> List[float]:
    """Minimize 0.5 * risk_aversion * w^T Cov w - w^T mu subject to capped simplex."""
    n = len(mu_ann)
    if n == 0:
        return []
    if n == 1:
        return [1.0]
    u = max(max_weight, 1.0 / n)
    w = list(w_init) if (w_init is not None and len(w_init) == n) else [1.0 / n] * n
    trace = sum(cov_ann[i][i] for i in range(n))
    L = max(1e-4, risk_aversion * trace + 1.0)
    step = 1.0 / L

    for _ in range(iters):
        cov_w = mat_vec(cov_ann, w)
        grad = [risk_aversion * cov_w[i] - mu_ann[i] for i in range(n)]
        cand = [w[i] - step * grad[i] for i in range(n)]
        w_next = project_capped_simplex(cand, u)
        if sum(abs(a - b) for a, b in zip(w_next, w)) < 1e-7:
            w = w_next
            break
        w = w_next
    return w


def solve_max_sharpe(
    mu_ann: Sequence[float],
    cov_ann: Sequence[List[float]],
    rf_dec: float,
    max_weight: float = 1.0,
) -> List[float]:
    """
    Find maximum Sharpe ratio portfolio on the capped simplex by sweeping
    risk aversion across the efficient frontier and refining with projected gradient ascent on Sharpe.
    """
    n = len(mu_ann)
    if n == 0:
        return []
    if n == 1:
        return [1.0]

    u = max(max_weight, 1.0 / n)
    best_w = solve_min_variance(cov_ann, u)
    _, _, best_sharpe = portfolio_stats(best_w, mu_ann, cov_ann, rf_dec)

    # Sweep risk aversion lambda across log-grid
    for lam in [0.05, 0.15, 0.35, 0.75, 1.5, 3.0, 6.0, 12.0, 25.0, 60.0, 150.0]:
        cand = solve_mean_variance_target(mu_ann, cov_ann, lam, u, iters=300)
        _, _, sh = portfolio_stats(cand, mu_ann, cov_ann, rf_dec)
        if sh > best_sharpe:
            best_sharpe = sh
            best_w = cand

    # Local projected gradient ascent refinement directly on Sharpe ratio
    w = list(best_w)
    lr = 0.05
    for _ in range(250):
        ret, vol, sh = portfolio_stats(w, mu_ann, cov_ann, rf_dec)
        if vol <= 1e-8:
            break
        cov_w = mat_vec(cov_ann, w)
        # Gradient of (ret - rf)/vol wrt w: (mu * vol - (ret - rf)*(Cov w)/vol) / vol^2
        grad = [
            (mu_ann[i] * vol - (ret - rf_dec) * (cov_w[i] / vol)) / (vol * vol)
            for i in range(n)
        ]
        cand = project_capped_simplex([w[i] + lr * grad[i] for i in range(n)], u)
        _, _, sh_new = portfolio_stats(cand, mu_ann, cov_ann, rf_dec)
        if sh_new > sh + 1e-9:
            w = cand
            if sh_new > best_sharpe:
                best_sharpe = sh_new
                best_w = list(w)
        else:
            lr *= 0.5
            if lr < 1e-5:
                break

    return best_w


def solve_risk_parity(
    cov_ann: Sequence[List[float]],
    max_weight: float = 1.0,
    iters: int = 350,
) -> List[float]:
    """
    Solve Equal Risk Contribution (Risk Parity) via Spinu cyclical/multiplicative updates
    followed by capped-simplex projection if box constraint binds.
    """
    n = len(cov_ann)
    if n == 0:
        return []
    if n == 1:
        return [1.0]

    u = max(max_weight, 1.0 / n)
    vols = [math.sqrt(max(1e-8, cov_ann[i][i])) for i in range(n)]
    inv_vols = [1.0 / v for v in vols]
    s = sum(inv_vols)
    w = [iv / s for iv in inv_vols]

    # Multiplicative risk-budget fixed point iteration (Roncalli / Maillard)
    for _ in range(iters):
        cov_w = mat_vec(cov_ann, w)
        var = max(1e-12, sum(w[i] * cov_w[i] for i in range(n)))
        target_rc = var / n
        w_new = []
        for i in range(n):
            rc_i = max(1e-12, w[i] * cov_w[i])
            ratio = math.sqrt(target_rc / rc_i)
            # Damped update for smooth convergence
            w_i = w[i] * (0.5 + 0.5 * ratio)
            w_new.append(min(u, max(1e-6, w_i)))
        tot = sum(w_new)
        w_new = [x / tot for x in w_new]
        if sum(abs(a - b) for a, b in zip(w_new, w)) < 1e-8:
            w = w_new
            break
        w = w_new

    if any(x > u + 1e-6 for x in w):
        w = project_capped_simplex(w, u)
    return w


def optimize_portfolio(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    rf_annual_pct: float = float(payload.get("riskFreeRatePct", 4.25))
    max_weight_pct: float = float(payload.get("maxWeightPct", 100.0))
    meta_in: dict = payload.get("meta", {})

    dates, _, asset_returns, current_weights, missing_filled = build_portfolio_return_series(holdings, series_map)
    tickers = list(current_weights.keys())

    if not tickers or len(dates) < 5:
        return {
            "tickers": tickers,
            "current": {"name": "Current Portfolio", "weights": {}, "expectedReturnPct": 0.0, "volatilityPct": 0.0, "sharpeRatio": 0.0},
            "minVariance": {"name": "Minimum Variance", "weights": {}, "expectedReturnPct": 0.0, "volatilityPct": 0.0, "sharpeRatio": 0.0},
            "maxSharpe": {"name": "Maximum Sharpe Ratio", "weights": {}, "expectedReturnPct": 0.0, "volatilityPct": 0.0, "sharpeRatio": 0.0},
            "equalWeight": {"name": "Equal Weight (1/N)", "weights": {}, "expectedReturnPct": 0.0, "volatilityPct": 0.0, "sharpeRatio": 0.0},
            "riskParity": {"name": "Risk Parity (ERC)", "weights": {}, "expectedReturnPct": 0.0, "volatilityPct": 0.0, "sharpeRatio": 0.0},
            "efficientFrontier": [],
            "proposedChanges": [],
            "constraints": {"longOnly": True, "maxWeightPct": max_weight_pct, "riskFreeRatePct": rf_annual_pct},
            "methodology": {
                "explanation": "Add at least 2 assets with historical price history to construct an efficient frontier.",
                "limitations": [],
            },
            "meta": meta_in,
        }

    ret_mat = [asset_returns[t] for t in tickers]
    mu_ann = [mean(r) * TRADING_DAYS_PER_YEAR for r in ret_mat]
    cov_ann = compute_covariance_matrix(ret_mat, annualize=True)
    rf_dec = rf_annual_pct / 100.0
    max_w = max(1.0 / len(tickers), min(1.0, max_weight_pct / 100.0))

    w_curr = [current_weights[t] for t in tickers]
    w_minv = solve_min_variance(cov_ann, max_w)
    w_maxs = solve_max_sharpe(mu_ann, cov_ann, rf_dec, max_w)
    w_eq = [1.0 / len(tickers)] * len(tickers)
    w_rp = solve_risk_parity(cov_ann, max_w)

    def format_port(name: str, w: Sequence[float]) -> dict:
        ret, vol, sh = portfolio_stats(w, mu_ann, cov_ann, rf_dec)
        return {
            "name": name,
            "weights": {tickers[i]: round(w[i] * 100.0, 2) for i in range(len(tickers))},
            "expectedReturnPct": round(ret * 100.0, 2),
            "volatilityPct": round(vol * 100.0, 2),
            "sharpeRatio": round(sh, 3),
        }

    # Build Efficient Frontier across risk aversion continuum
    frontier_pts = []
    lambdas = [
        2500.0, 1200.0, 700.0, 400.0, 250.0, 160.0, 110.0, 80.0, 55.0, 40.0,
        28.0, 20.0, 14.0, 10.0, 7.0, 5.0, 3.5, 2.5, 1.8, 1.2, 0.8, 0.5, 0.25, 0.1, 0.03, 0.005,
    ]
    seen_vol = set()
    w_warm = list(w_minv)
    for lam in lambdas:
        wf = solve_mean_variance_target(mu_ann, cov_ann, lam, max_w, iters=180, w_init=w_warm)
        w_warm = wf
        ret, vol, sh = portfolio_stats(wf, mu_ann, cov_ann, rf_dec)
        v_key = round(vol * 100.0, 2)
        if v_key not in seen_vol:
            seen_vol.add(v_key)
            frontier_pts.append({
                "expectedReturnPct": round(ret * 100.0, 2),
                "volatilityPct": v_key,
                "sharpeRatio": round(sh, 3),
            })
    frontier_pts.sort(key=lambda p: p["volatilityPct"])

    proposed = []
    for i, t in enumerate(tickers):
        cw = w_curr[i] * 100.0
        msw = w_maxs[i] * 100.0
        rpw = w_rp[i] * 100.0
        proposed.append({
            "ticker": t,
            "currentWeightPct": round(cw, 2),
            "minVarWeightPct": round(w_minv[i] * 100.0, 2),
            "maxSharpeWeightPct": round(msw, 2),
            "riskParityWeightPct": round(rpw, 2),
            "deltaMaxSharpePct": round(msw - cw, 2),
            "deltaRiskParityPct": round(rpw - cw, 2),
        })

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(dates)
    meta_out["startDate"] = dates[0]
    meta_out["endDate"] = dates[-1]
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "tickers": tickers,
        "current": format_port("Current Portfolio", w_curr),
        "minVariance": format_port("Minimum Variance", w_minv),
        "maxSharpe": format_port("Maximum Sharpe Ratio", w_maxs),
        "equalWeight": format_port("Equal Weight (1/N)", w_eq),
        "riskParity": format_port("Risk Parity (ERC)", w_rp),
        "efficientFrontier": frontier_pts,
        "proposedChanges": proposed,
        "constraints": {
            "longOnly": True,
            "maxWeightPct": round(max_w * 100.0, 1),
            "riskFreeRatePct": rf_annual_pct,
        },
        "methodology": {
            "explanation": (
                "Markowitz Mean-Variance Optimization solves for portfolio weights on the bounded long-only simplex "
                "(0% <= w_i <= maxCap, sum w_i = 100%) using annualized historical mean returns and sample covariance. "
                "Risk Parity solves for weights where each holding contributes an equal share of total portfolio variance."
            ),
            "limitations": [
                "Sample historical mean returns carry high estimation error and can cause corner-solution allocations without weight caps.",
                "Variance-covariance matrices assume stationary linear correlations and may underestimate tail co-movement during crises.",
                "Outputs are hypothetical analytical benchmarks — no trades or account modifications are performed.",
            ],
        },
        "meta": meta_out,
    }
