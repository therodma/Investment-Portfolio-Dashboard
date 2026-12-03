"""Institutional Portfolio Risk Management Engine."""

from __future__ import annotations

import math
from typing import Dict, List, Optional, Sequence, Tuple

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    align_price_series,
    compute_simple_returns,
    covariance,
    mean,
    norm_pdf,
    norm_ppf,
    quantile,
    sample_std,
    sample_variance,
)
from .portfolio_analytics import build_portfolio_return_series


def compute_drawdown_stats(
    dates: Sequence[str],
    returns: Sequence[float],
) -> Tuple[List[dict], Optional[float], Optional[str], Optional[str], Optional[str], Optional[float]]:
    """
    Compute full drawdown curve, max drawdown %, peak date, trough date, recovery date, and current drawdown %.
    """
    if not returns or len(dates) < 2:
        return [], None, None, None, None, None

    equity = 1.0
    peak = 1.0
    peak_date = dates[0]
    max_dd = 0.0
    mdd_peak_date: Optional[str] = dates[0]
    mdd_trough_date: Optional[str] = dates[0]
    mdd_trough_idx = 0

    series: List[dict] = [{"date": dates[0], "drawdownPct": 0.0}]
    equities: List[float] = [1.0]

    for idx, r in enumerate(returns):
        equity *= (1.0 + r)
        d = dates[idx + 1]
        equities.append(equity)
        if equity > peak:
            peak = equity
            peak_date = d
        dd = (equity / peak) - 1.0
        series.append({"date": d, "drawdownPct": round(dd * 100.0, 2)})
        if dd < max_dd:
            max_dd = dd
            mdd_peak_date = peak_date
            mdd_trough_date = d
            mdd_trough_idx = idx + 1

    # Recovery date: first date after trough where equity >= peak equity at mdd_peak_date
    recovery_date: Optional[str] = None
    if max_dd < 0.0:
        peak_idx = list(dates).index(mdd_peak_date) if mdd_peak_date in dates else 0
        target_peak = equities[peak_idx]
        for j in range(mdd_trough_idx + 1, len(equities)):
            if equities[j] >= target_peak - 1e-12:
                recovery_date = dates[j]
                break

    current_dd_pct = round(series[-1]["drawdownPct"], 2) if series else None
    return (
        series,
        round(max_dd * 100.0, 2),
        mdd_peak_date,
        mdd_trough_date,
        recovery_date,
        current_dd_pct,
    )


def compute_risk_metrics_from_returns(
    port_returns: Sequence[float],
    bench_returns: Optional[Sequence[float]],
    dates: Sequence[str],
    portfolio_value: float,
    rf_annual_pct: float = 4.25,
    confidence_level: float = 0.95,
) -> dict:
    if len(port_returns) < 2:
        return {
            "metrics": {
                "annualizedVolatilityPct": None,
                "dailyStdDevPct": None,
                "monthlyStdDevPct": None,
                "downsideDeviationPct": None,
                "sharpeRatio": None,
                "sortinoRatio": None,
                "treynorRatio": None,
                "maxDrawdownPct": None,
                "maxDrawdownPeakDate": None,
                "maxDrawdownTroughDate": None,
                "maxDrawdownRecoveryDate": None,
                "currentDrawdownPct": None,
                "beta": None,
                "jensensAlphaPct": None,
                "historicalVarPct": None,
                "parametricVarPct": None,
                "historicalCvarPct": None,
                "parametricCvarPct": None,
                "historicalVarDollars": None,
                "parametricVarDollars": None,
                "historicalCvarDollars": None,
                "trackingErrorPct": None,
                "informationRatio": None,
            },
            "drawdownSeries": [],
            "returnDistribution": [],
        }

    rf_dec = rf_annual_pct / 100.0
    rf_daily = rf_dec / TRADING_DAYS_PER_YEAR

    daily_mean = mean(port_returns)
    daily_std = sample_std(port_returns)
    ann_return = daily_mean * TRADING_DAYS_PER_YEAR
    ann_vol = daily_std * math.sqrt(TRADING_DAYS_PER_YEAR)
    monthly_std = daily_std * math.sqrt(21.0)

    # Downside deviation relative to daily MAR = rf_daily
    downside_diffs = [min(0.0, r - rf_daily) ** 2 for r in port_returns]
    downside_dev_daily = math.sqrt(sum(downside_diffs) / len(port_returns))
    downside_dev_ann = downside_dev_daily * math.sqrt(TRADING_DAYS_PER_YEAR)

    sharpe = ((ann_return - rf_dec) / ann_vol) if ann_vol > 1e-9 else None
    sortino = ((ann_return - rf_dec) / downside_dev_ann) if downside_dev_ann > 1e-9 else None

    # Historical & Parametric VaR / CVaR (1-day loss expressed as positive % loss, or negative tail; we express as positive loss magnitude % & $)
    alpha = max(0.001, min(0.25, 1.0 - confidence_level))
    sorted_rets = sorted(port_returns)
    hist_var_ret = quantile(sorted_rets, alpha)  # typically negative
    tail = [r for r in sorted_rets if r <= hist_var_ret]
    hist_cvar_ret = mean(tail) if tail else hist_var_ret

    z_alpha = norm_ppf(alpha)  # negative, e.g. -1.64485 for 95%
    param_var_ret = daily_mean + z_alpha * daily_std
    # Parametric Normal Expected Shortfall: mu - sigma * phi(z_alpha) / alpha
    param_cvar_ret = daily_mean - daily_std * (norm_pdf(z_alpha) / alpha)

    hist_var_loss_pct = max(0.0, -hist_var_ret * 100.0)
    param_var_loss_pct = max(0.0, -param_var_ret * 100.0)
    hist_cvar_loss_pct = max(0.0, -hist_cvar_ret * 100.0)
    param_cvar_loss_pct = max(0.0, -param_cvar_ret * 100.0)

    # Drawdown
    dd_series, max_dd, peak_d, trough_d, rec_d, curr_dd = compute_drawdown_stats(dates, port_returns)
    if len(dd_series) > 300:
        step = max(1, len(dd_series) // 300)
        sampled = dd_series[::step]
        if sampled[-1]["date"] != dd_series[-1]["date"]:
            sampled.append(dd_series[-1])
        dd_series = sampled

    # Benchmark-relative metrics
    beta: Optional[float] = None
    jensens_alpha_pct: Optional[float] = None
    treynor: Optional[float] = None
    tracking_error_pct: Optional[float] = None
    info_ratio: Optional[float] = None

    if bench_returns and len(bench_returns) == len(port_returns):
        var_b = sample_variance(bench_returns)
        if var_b > 1e-12:
            beta = covariance(port_returns, bench_returns) / var_b
            bench_ann_ret = mean(bench_returns) * TRADING_DAYS_PER_YEAR
            jensens_alpha_pct = (ann_return - (rf_dec + beta * (bench_ann_ret - rf_dec))) * 100.0
            if abs(beta) > 1e-6:
                treynor = (ann_return - rf_dec) / beta

        active_rets = [p - b for p, b in zip(port_returns, bench_returns)]
        te_ann = sample_std(active_rets) * math.sqrt(TRADING_DAYS_PER_YEAR)
        tracking_error_pct = te_ann * 100.0
        if te_ann > 1e-9:
            info_ratio = (mean(active_rets) * TRADING_DAYS_PER_YEAR) / te_ann

    # Histogram buckets for daily returns
    min_r = min(port_returns) * 100.0
    max_r = max(port_returns) * 100.0
    span = max(0.5, max_r - min_r)
    bins = 16
    step_w = span / bins
    hist_buckets = []
    for b in range(bins):
        lo = min_r + b * step_w
        hi = lo + step_w
        if b == bins - 1:
            cnt = sum(1 for r in port_returns if lo <= r * 100.0 <= hi + 1e-9)
        else:
            cnt = sum(1 for r in port_returns if lo <= r * 100.0 < hi)
        mid = 0.5 * (lo + hi)
        hist_buckets.append({
            "bucket": f"{lo:.1f}% to {hi:.1f}%",
            "midpointPct": round(mid, 2),
            "count": cnt,
        })

    return {
        "metrics": {
            "annualizedVolatilityPct": round(ann_vol * 100.0, 2),
            "dailyStdDevPct": round(daily_std * 100.0, 3),
            "monthlyStdDevPct": round(monthly_std * 100.0, 2),
            "downsideDeviationPct": round(downside_dev_ann * 100.0, 2),
            "sharpeRatio": round(sharpe, 3) if sharpe is not None else None,
            "sortinoRatio": round(sortino, 3) if sortino is not None else None,
            "treynorRatio": round(treynor, 3) if treynor is not None else None,
            "maxDrawdownPct": max_dd,
            "maxDrawdownPeakDate": peak_d,
            "maxDrawdownTroughDate": trough_d,
            "maxDrawdownRecoveryDate": rec_d,
            "currentDrawdownPct": curr_dd,
            "beta": round(beta, 3) if beta is not None else None,
            "jensensAlphaPct": round(jensens_alpha_pct, 2) if jensens_alpha_pct is not None else None,
            "historicalVarPct": round(hist_var_loss_pct, 2),
            "parametricVarPct": round(param_var_loss_pct, 2),
            "historicalCvarPct": round(hist_cvar_loss_pct, 2),
            "parametricCvarPct": round(param_cvar_loss_pct, 2),
            "historicalVarDollars": round(portfolio_value * (hist_var_loss_pct / 100.0), 2),
            "parametricVarDollars": round(portfolio_value * (param_var_loss_pct / 100.0), 2),
            "historicalCvarDollars": round(portfolio_value * (hist_cvar_loss_pct / 100.0), 2),
            "trackingErrorPct": round(tracking_error_pct, 2) if tracking_error_pct is not None else None,
            "informationRatio": round(info_ratio, 3) if info_ratio is not None else None,
        },
        "drawdownSeries": dd_series,
        "returnDistribution": hist_buckets,
    }


def analyze_portfolio_risk(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    benchmark_ticker: str = str(payload.get("benchmark", "SPY")).upper()
    rf_annual_pct: float = float(payload.get("riskFreeRatePct", 4.25))
    confidence_level: float = float(payload.get("confidenceLevel", 0.95))
    period: str = str(payload.get("period", "1Y"))
    meta_in: dict = payload.get("meta", {})

    total_val = sum(float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0))) for h in holdings)
    dates, port_returns, _, weights, missing_filled = build_portfolio_return_series(holdings, series_map)

    bench_returns: Optional[List[float]] = None
    aligned_dates = dates
    aligned_port_returns = port_returns

    if dates and benchmark_ticker in series_map and weights:
        all_tickers = list(weights.keys()) + ([benchmark_ticker] if benchmark_ticker not in weights else [])
        c_dates, c_prices, c_missing = align_price_series(series_map, all_tickers, use_adj_close=True)
        if len(c_dates) >= 2 and benchmark_ticker in c_prices:
            aligned_dates = c_dates
            missing_filled = max(missing_filled, c_missing)
            bench_returns = compute_simple_returns(c_prices[benchmark_ticker])
            asset_rets = {t: compute_simple_returns(c_prices[t]) for t in weights.keys()}
            aligned_port_returns = [
                sum(weights[t] * asset_rets[t][i] for t in weights.keys())
                for i in range(len(bench_returns))
            ]

    res = compute_risk_metrics_from_returns(
        aligned_port_returns,
        bench_returns,
        aligned_dates,
        total_val,
        rf_annual_pct=rf_annual_pct,
        confidence_level=confidence_level,
    )

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(aligned_dates)
    meta_out["startDate"] = aligned_dates[0] if aligned_dates else None
    meta_out["endDate"] = aligned_dates[-1] if aligned_dates else None
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "metrics": res["metrics"],
        "drawdownSeries": res["drawdownSeries"],
        "returnDistribution": res["returnDistribution"],
        "classifications": {
            "historicalObservations": [
                "Maximum Drawdown & Peak/Trough/Recovery dates",
                "Historical 1-Day Value at Risk (empirical quantile)",
                "Historical Conditional Value at Risk (Expected Shortfall)",
                "Daily & Monthly realized return distribution",
            ],
            "statisticalEstimates": [
                "Annualized Volatility & Downside Deviation (252-day scaling)",
                "Sharpe, Sortino, Treynor & Information Ratios",
                "OLS Portfolio Beta, Jensen's Alpha & Tracking Error",
                "Parametric Normal VaR & CVaR (mean-variance normal assumption)",
            ],
            "forwardAssumptions": [
                f"Risk-Free Rate fixed at {rf_annual_pct:.2f}% annual ({meta_in.get('riskFreeRateSource', 'Treasury yield')})",
                "VaR/CVaR confidence interval assumes stationary return distribution over 1-day horizon",
            ],
        },
        "config": {
            "period": period,
            "benchmark": benchmark_ticker,
            "riskFreeRatePct": rf_annual_pct,
            "confidenceLevel": confidence_level,
        },
        "meta": meta_out,
    }
