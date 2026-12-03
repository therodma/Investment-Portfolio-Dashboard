"""Benchmark Comparison & Rolling Relative Attribution Engine."""

from __future__ import annotations

import math
from typing import Dict, List

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    align_price_series,
    compute_simple_returns,
    correlation,
    covariance,
    mean,
    sample_std,
    sample_variance,
)
from .portfolio_analytics import build_portfolio_return_series
from .risk_metrics import compute_drawdown_stats


def analyze_benchmark_comparison(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    benchmark_ticker: str = str(payload.get("benchmark", "SPY")).upper()
    benchmark_name: str = str(payload.get("benchmarkName", benchmark_ticker))
    rf_annual_pct: float = float(payload.get("riskFreeRatePct", 4.25))
    meta_in: dict = payload.get("meta", {})

    _, _, _, weights, _ = build_portfolio_return_series(holdings, series_map)

    empty_resp = {
        "benchmark": {"ticker": benchmark_ticker, "name": benchmark_name},
        "metrics": {
            "portfolioCumulativePct": 0.0,
            "benchmarkCumulativePct": 0.0,
            "excessReturnPct": 0.0,
            "portfolioCagrPct": None,
            "benchmarkCagrPct": None,
            "portfolioVolPct": 0.0,
            "benchmarkVolPct": 0.0,
            "relativeVolRatio": None,
            "portfolioSharpe": None,
            "benchmarkSharpe": None,
            "beta": None,
            "jensensAlphaPct": None,
            "trackingErrorPct": None,
            "informationRatio": None,
            "portfolioMaxDrawdownPct": 0.0,
            "benchmarkMaxDrawdownPct": 0.0,
            "correlation": None,
            "upCapturePct": None,
            "downCapturePct": None,
        },
        "series": [],
        "rollingSeries": [],
        "meta": meta_in,
    }

    if not weights or benchmark_ticker not in series_map:
        return empty_resp

    all_tickers = list(weights.keys()) + ([benchmark_ticker] if benchmark_ticker not in weights else [])
    dates, aligned_prices, missing_filled = align_price_series(series_map, all_tickers, use_adj_close=True)
    if len(dates) < 3 or benchmark_ticker not in aligned_prices:
        return empty_resp

    asset_rets = {t: compute_simple_returns(aligned_prices[t]) for t in weights.keys()}
    bench_rets = compute_simple_returns(aligned_prices[benchmark_ticker])
    n = len(bench_rets)
    port_rets = [sum(weights[t] * asset_rets[t][i] for t in weights.keys()) for i in range(n)]

    port_idx = [100.0]
    bench_idx = [100.0]
    for i in range(n):
        port_idx.append(port_idx[-1] * (1.0 + port_rets[i]))
        bench_idx.append(bench_idx[-1] * (1.0 + bench_rets[i]))

    port_cum = (port_idx[-1] / 100.0 - 1.0) * 100.0
    bench_cum = (bench_idx[-1] / 100.0 - 1.0) * 100.0
    excess = port_cum - bench_cum

    years = n / TRADING_DAYS_PER_YEAR
    port_cagr = ((port_idx[-1] / 100.0) ** (1.0 / years) - 1.0) * 100.0 if years > 0 and port_idx[-1] > 0 else None
    bench_cagr = ((bench_idx[-1] / 100.0) ** (1.0 / years) - 1.0) * 100.0 if years > 0 and bench_idx[-1] > 0 else None

    port_vol = sample_std(port_rets) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
    bench_vol = sample_std(bench_rets) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
    rel_vol = (port_vol / bench_vol) if bench_vol > 1e-9 else None

    rf_dec = rf_annual_pct / 100.0
    port_ann_ret = mean(port_rets) * TRADING_DAYS_PER_YEAR
    bench_ann_ret = mean(bench_rets) * TRADING_DAYS_PER_YEAR
    port_sharpe = ((port_ann_ret - rf_dec) / (port_vol / 100.0)) if port_vol > 1e-9 else None
    bench_sharpe = ((bench_ann_ret - rf_dec) / (bench_vol / 100.0)) if bench_vol > 1e-9 else None

    var_b = sample_variance(bench_rets)
    beta = (covariance(port_rets, bench_rets) / var_b) if var_b > 1e-12 else None
    alpha_pct = ((port_ann_ret - (rf_dec + beta * (bench_ann_ret - rf_dec))) * 100.0) if beta is not None else None
    corr = correlation(port_rets, bench_rets)

    active = [p - b for p, b in zip(port_rets, bench_rets)]
    te = sample_std(active) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
    ir = ((mean(active) * TRADING_DAYS_PER_YEAR) / (te / 100.0)) if te > 1e-9 else None

    port_dd_s, port_mdd, *_ = compute_drawdown_stats(dates, port_rets)
    bench_dd_s, bench_mdd, *_ = compute_drawdown_stats(dates, bench_rets)

    # Up/Down capture ratios
    up_p = [p for p, b in zip(port_rets, bench_rets) if b > 0]
    up_b = [b for b in bench_rets if b > 0]
    dn_p = [p for p, b in zip(port_rets, bench_rets) if b < 0]
    dn_b = [b for b in bench_rets if b < 0]
    up_cap = ((mean(up_p) / mean(up_b)) * 100.0) if up_b and abs(mean(up_b)) > 1e-9 else None
    dn_cap = ((mean(dn_p) / mean(dn_b)) * 100.0) if dn_b and abs(mean(dn_b)) > 1e-9 else None

    # Combined aligned time series (sampled up to ~250 points for smooth rendering)
    full_series = []
    for i in range(len(dates)):
        p_dd = port_dd_s[i]["drawdownPct"]
        b_dd = bench_dd_s[i]["drawdownPct"]
        full_series.append({
            "date": dates[i],
            "portfolioIndexed": round(port_idx[i], 2),
            "benchmarkIndexed": round(bench_idx[i], 2),
            "excessPct": round(port_idx[i] - bench_idx[i], 2),
            "portfolioDrawdownPct": p_dd,
            "benchmarkDrawdownPct": b_dd,
            "relativeDrawdownPct": round(p_dd - b_dd, 2),
        })

    step = max(1, len(full_series) // 250)
    sampled_series = full_series[::step]
    if sampled_series[-1]["date"] != full_series[-1]["date"]:
        sampled_series.append(full_series[-1])

    # Rolling window beta, alpha, and tracking error (adaptive window: 60 days if >= 90 days else 20 days)
    win = 60 if n >= 90 else max(10, n // 3)
    rolling_full = []
    if n >= win:
        for i in range(win, n + 1):
            pw = port_rets[i - win : i]
            bw = bench_rets[i - win : i]
            vb = sample_variance(bw)
            rb = (covariance(pw, bw) / vb) if vb > 1e-12 else None
            ra = None
            if rb is not None:
                p_ann = mean(pw) * TRADING_DAYS_PER_YEAR
                b_ann = mean(bw) * TRADING_DAYS_PER_YEAR
                ra = (p_ann - (rf_dec + rb * (b_ann - rf_dec))) * 100.0
            act_w = [p - b for p, b in zip(pw, bw)]
            rte = sample_std(act_w) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
            rolling_full.append({
                "date": dates[i],
                "rollingBeta": round(rb, 3) if rb is not None else None,
                "rollingAlphaPct": round(ra, 2) if ra is not None else None,
                "rollingTrackingErrorPct": round(rte, 2),
            })

    r_step = max(1, len(rolling_full) // 180) if rolling_full else 1
    sampled_rolling = rolling_full[::r_step]
    if rolling_full and sampled_rolling[-1]["date"] != rolling_full[-1]["date"]:
        sampled_rolling.append(rolling_full[-1])

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(dates)
    meta_out["startDate"] = dates[0]
    meta_out["endDate"] = dates[-1]
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "benchmark": {"ticker": benchmark_ticker, "name": benchmark_name},
        "metrics": {
            "portfolioCumulativePct": round(port_cum, 2),
            "benchmarkCumulativePct": round(bench_cum, 2),
            "excessReturnPct": round(excess, 2),
            "portfolioCagrPct": round(port_cagr, 2) if port_cagr is not None else None,
            "benchmarkCagrPct": round(bench_cagr, 2) if bench_cagr is not None else None,
            "portfolioVolPct": round(port_vol, 2),
            "benchmarkVolPct": round(bench_vol, 2),
            "relativeVolRatio": round(rel_vol, 3) if rel_vol is not None else None,
            "portfolioSharpe": round(port_sharpe, 3) if port_sharpe is not None else None,
            "benchmarkSharpe": round(bench_sharpe, 3) if bench_sharpe is not None else None,
            "beta": round(beta, 3) if beta is not None else None,
            "jensensAlphaPct": round(alpha_pct, 2) if alpha_pct is not None else None,
            "trackingErrorPct": round(te, 2),
            "informationRatio": round(ir, 3) if ir is not None else None,
            "portfolioMaxDrawdownPct": port_mdd if port_mdd is not None else 0.0,
            "benchmarkMaxDrawdownPct": bench_mdd if bench_mdd is not None else 0.0,
            "correlation": round(corr, 3),
            "upCapturePct": round(up_cap, 1) if up_cap is not None else None,
            "downCapturePct": round(dn_cap, 1) if dn_cap is not None else None,
        },
        "series": sampled_series,
        "rollingSeries": sampled_rolling,
        "meta": meta_out,
    }
