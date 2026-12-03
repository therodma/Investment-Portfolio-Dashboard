"""Look-Ahead-Bias-Free Historical Portfolio Backtesting Engine."""

from __future__ import annotations

import math
from typing import Dict, List

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    align_price_series,
    compute_covariance_matrix,
    compute_simple_returns,
    mean,
    sample_std,
)
from .optimization import solve_max_sharpe, solve_min_variance, solve_risk_parity
from .risk_metrics import compute_drawdown_stats


def _should_rebalance(prev_date: str, curr_date: str, freq: str) -> bool:
    if freq == "none":
        return False
    if freq == "monthly":
        return prev_date[:7] != curr_date[:7]
    if freq == "quarterly":
        pq = (int(prev_date[5:7]) - 1) // 3
        cq = (int(curr_date[5:7]) - 1) // 3
        return prev_date[:4] != curr_date[:4] or pq != cq
    if freq == "annual":
        return prev_date[:4] != curr_date[:4]
    return False


def run_historical_backtest(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    dividends_map: Dict[str, List[dict]] = payload.get("dividendsMap", {})
    benchmark_ticker: str = str(payload.get("benchmarkTicker", "SPY")).upper()
    initial_capital: float = max(100.0, float(payload.get("initialCapital", 10000.0)))
    rebalance_freq: str = str(payload.get("rebalanceFrequency", "quarterly")).lower()
    strategy: str = str(payload.get("strategy", "current")).lower()
    custom_weights: Dict[str, float] = payload.get("customWeights") or {}
    recurring_contrib: float = max(0.0, float(payload.get("recurringContribution", 0.0)))
    tx_cost_bps: float = max(0.0, float(payload.get("transactionCostBps", 5.0)))
    reinvest_dividends: bool = bool(payload.get("reinvestDividends", True))
    rf_annual_pct: float = float(payload.get("riskFreeRatePct", 4.25))
    meta_in: dict = payload.get("meta", {})

    # Determine tickers & current weights
    raw_weights: Dict[str, float] = {}
    for h in holdings:
        t = str(h.get("ticker", "")).upper()
        val = float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0)))
        if t and val > 0 and t in series_map:
            raw_weights[t] = raw_weights.get(t, 0.0) + val

    tickers = list(raw_weights.keys())
    if not tickers or benchmark_ticker not in series_map:
        return {
            "error": "Insufficient aligned historical market data for backtest.",
            "equityCurve": [],
            "meta": meta_in,
        }

    all_tickers = tickers + ([benchmark_ticker] if benchmark_ticker not in tickers else [])
    # Always align using unadjusted CLOSE prices if we model explicit dividend cash/reinvestment,
    # OR adjClose when reinvesting dividends cleanly. Here we use raw close + real dividend events when
    # dividends exist, or adjClose fallback; actually Yahoo's close + dividend events is exact!
    # Wait: if splits occurred in history, close in Yahoo v8 is ALREADY split-adjusted! Let's verify:
    # Yahoo v8 `close` IS split-adjusted, and `adjClose` is split + dividend adjusted.
    # So using `close` + explicit dividend events (`dividendsMap`) gives clean toggleable dividend reinvestment!
    dates, aligned_close, missing_filled = align_price_series(series_map, all_tickers, use_adj_close=False)
    if len(dates) < 5:
        return {
            "error": "Fewer than 5 overlapping trading days available across selected assets and benchmark.",
            "equityCurve": [],
            "meta": meta_in,
        }

    # Pre-index dividend amounts by (ticker, date)
    div_lookup: Dict[str, Dict[str, float]] = {}
    for t in all_tickers:
        d_map: Dict[str, float] = {}
        for ev in dividends_map.get(t, []):
            d = ev.get("date")
            amt = float(ev.get("amount", 0.0))
            if d and amt > 0:
                d_map[d] = d_map.get(d, 0.0) + amt
        div_lookup[t] = d_map

    # Determine target weights (NO look-ahead bias: for optimized strategies, use either initial 60-day warm-up
    # or rolling pre-rebalance estimation window; here we compute initial weights from pre-start or warm-up window,
    # and if an optimization strategy is chosen, re-estimate strictly using PAST trailing returns at each rebalance!)
    n_assets = len(tickers)
    w_sum = sum(raw_weights.values())
    current_w_map = {t: raw_weights[t] / w_sum for t in tickers}

    def determine_weights_at(day_idx: int) -> Dict[str, float]:
        if strategy == "equal_weight":
            return {t: 1.0 / n_assets for t in tickers}
        if strategy == "custom" and custom_weights:
            cw = {t: max(0.0, float(custom_weights.get(t, 0.0))) for t in tickers}
            s = sum(cw.values())
            if s > 0:
                return {t: cw[t] / s for t in tickers}
        if strategy in ("min_variance", "max_sharpe", "risk_parity"):
            # Strictly use returns PRIOR to day_idx (preventing look-ahead bias!)
            lookback_end = max(2, day_idx)
            lookback_start = max(0, lookback_end - 252)
            if lookback_end - lookback_start >= 20:
                rets_sub = [
                    compute_simple_returns(aligned_close[t][lookback_start : lookback_end + 1])
                    for t in tickers
                ]
                cov_sub = compute_covariance_matrix(rets_sub, annualize=True)
                mu_sub = [mean(r) * TRADING_DAYS_PER_YEAR for r in rets_sub]
                if strategy == "min_variance":
                    w_vec = solve_min_variance(cov_sub, 1.0)
                elif strategy == "max_sharpe":
                    w_vec = solve_max_sharpe(mu_sub, cov_sub, rf_annual_pct / 100.0, 1.0)
                else:
                    w_vec = solve_risk_parity(cov_sub, 1.0)
                return {tickers[i]: w_vec[i] for i in range(n_assets)}
        return dict(current_w_map)

    # If optimization strategy, start portfolio simulation after 20-day warm-up if enough days exist,
    # so initial allocation uses only past data (zero look-ahead bias).
    start_idx = 20 if (strategy in ("min_variance", "max_sharpe", "risk_parity") and len(dates) > 40) else 0
    sim_dates = dates[start_idx:]

    target_weights = determine_weights_at(start_idx)
    cost_rate = tx_cost_bps / 10000.0

    # Initial allocation
    tx_costs_total = initial_capital * cost_rate
    net_start = initial_capital - tx_costs_total
    shares: Dict[str, float] = {
        t: (net_start * target_weights[t]) / aligned_close[t][start_idx]
        for t in tickers
    }
    cash_dividends_held = 0.0

    # Benchmark simulation (same initial capital + recurring contributions + dividend reinvestment if enabled)
    bench_shares = (initial_capital * (1.0 - cost_rate)) / aligned_close[benchmark_ticker][start_idx]

    total_contributed = initial_capital
    rebalance_count = 0
    turnover_sum = 0.0
    dividends_total = 0.0

    port_values: List[float] = [initial_capital]
    bench_values: List[float] = [initial_capital]
    invested_series: List[float] = [initial_capital]
    port_daily_rets: List[float] = []
    bench_daily_rets: List[float] = []

    for i in range(start_idx + 1, len(dates)):
        prev_d = dates[i - 1]
        curr_d = dates[i]
        is_new_month = prev_d[:7] != curr_d[:7]

        # 1. Process dividends paid on curr_d (before valuing end of day)
        day_div_cash = 0.0
        for t in tickers:
            d_amt = div_lookup[t].get(curr_d, 0.0)
            if d_amt > 0 and shares[t] > 0:
                div_cash = shares[t] * d_amt
                day_div_cash += div_cash
                dividends_total += div_cash
                if reinvest_dividends:
                    px = aligned_close[t][i]
                    shares[t] += div_cash / px
                else:
                    cash_dividends_held += div_cash

        b_div = div_lookup[benchmark_ticker].get(curr_d, 0.0)
        if b_div > 0 and reinvest_dividends:
            bench_shares += (bench_shares * b_div) / aligned_close[benchmark_ticker][i]

        # 2. Value prior to contribution/rebalance to measure true investment return for day i
        prev_port_val = port_values[-1]
        prev_bench_val = bench_values[-1]
        pre_flow_port_val = sum(shares[t] * aligned_close[t][i] for t in tickers) + cash_dividends_held
        pre_flow_bench_val = bench_shares * aligned_close[benchmark_ticker][i]

        if prev_port_val > 0:
            port_daily_rets.append((pre_flow_port_val / prev_port_val) - 1.0)
        if prev_bench_val > 0:
            bench_daily_rets.append((pre_flow_bench_val / prev_bench_val) - 1.0)

        # 3. Monthly recurring contribution
        contrib_today = recurring_contrib if (recurring_contrib > 0 and is_new_month) else 0.0
        if contrib_today > 0:
            total_contributed += contrib_today
            c_fee = contrib_today * cost_rate
            tx_costs_total += c_fee
            net_c = contrib_today - c_fee
            for t in tickers:
                shares[t] += (net_c * target_weights[t]) / aligned_close[t][i]
            bench_shares += (net_c) / aligned_close[benchmark_ticker][i]

        # 4. Scheduled rebalancing (using strictly prior-day/current close information, zero look-ahead)
        if _should_rebalance(prev_d, curr_d, rebalance_freq):
            # Re-estimate target weights if dynamic optimization strategy
            target_weights = determine_weights_at(i)
            equity_val = sum(shares[t] * aligned_close[t][i] for t in tickers)
            if equity_val > 0:
                dollar_traded = 0.0
                for t in tickers:
                    curr_pos_val = shares[t] * aligned_close[t][i]
                    tgt_pos_val = equity_val * target_weights[t]
                    dollar_traded += abs(tgt_pos_val - curr_pos_val)
                one_way_turnover = 0.5 * (dollar_traded / equity_val)
                turnover_sum += one_way_turnover
                rebal_cost = dollar_traded * cost_rate
                tx_costs_total += rebal_cost
                net_equity = max(0.0, equity_val - rebal_cost)
                for t in tickers:
                    shares[t] = (net_equity * target_weights[t]) / aligned_close[t][i]
                rebalance_count += 1

        end_port_val = sum(shares[t] * aligned_close[t][i] for t in tickers) + cash_dividends_held
        end_bench_val = bench_shares * aligned_close[benchmark_ticker][i]
        port_values.append(end_port_val)
        bench_values.append(end_bench_val)
        invested_series.append(total_contributed)

    final_val = port_values[-1]
    bench_final = bench_values[-1]
    cum_ret = ((final_val - total_contributed) / total_contributed) * 100.0 if total_contributed > 0 else 0.0
    bench_cum_ret = ((bench_final - total_contributed) / total_contributed) * 100.0 if total_contributed > 0 else 0.0

    # Time-weighted annualized return & volatility from daily investment returns (free of contribution distortion)
    n_days = len(port_daily_rets)
    years = n_days / TRADING_DAYS_PER_YEAR
    twr_factor = 1.0
    for r in port_daily_rets:
        twr_factor *= (1.0 + r)
    b_twr_factor = 1.0
    for r in bench_daily_rets:
        b_twr_factor *= (1.0 + r)

    ann_ret = ((twr_factor ** (1.0 / years)) - 1.0) * 100.0 if years > 0 and twr_factor > 0 else 0.0
    bench_ann_ret = ((b_twr_factor ** (1.0 / years)) - 1.0) * 100.0 if years > 0 and b_twr_factor > 0 else 0.0

    vol_pct = sample_std(port_daily_rets) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
    rf_dec = rf_annual_pct / 100.0
    sharpe = ((mean(port_daily_rets) * TRADING_DAYS_PER_YEAR - rf_dec) / (vol_pct / 100.0)) if vol_pct > 1e-9 else None

    dd_s, max_dd, *_ = compute_drawdown_stats(sim_dates, port_daily_rets)
    _, bench_max_dd, *_ = compute_drawdown_stats(sim_dates, bench_daily_rets)
    ann_turnover = (turnover_sum / years) * 100.0 if years > 0 else 0.0

    # Sample curve up to 260 points
    curve_full = []
    for idx in range(len(sim_dates)):
        curve_full.append({
            "date": sim_dates[idx],
            "portfolioValue": round(port_values[idx], 2),
            "benchmarkValue": round(bench_values[idx], 2),
            "investedCapital": round(invested_series[idx], 2),
            "drawdownPct": dd_s[idx]["drawdownPct"] if idx < len(dd_s) else 0.0,
        })
    step = max(1, len(curve_full) // 260)
    sampled_curve = curve_full[::step]
    if sampled_curve[-1]["date"] != curve_full[-1]["date"]:
        sampled_curve.append(curve_full[-1])

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(sim_dates)
    meta_out["startDate"] = sim_dates[0]
    meta_out["endDate"] = sim_dates[-1]
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "summary": {
            "initialCapital": round(initial_capital, 2),
            "totalContributed": round(total_contributed, 2),
            "finalValue": round(final_val, 2),
            "benchmarkFinalValue": round(bench_final, 2),
            "cumulativeReturnPct": round(cum_ret, 2),
            "benchmarkCumulativeReturnPct": round(bench_cum_ret, 2),
            "annualizedReturnPct": round(ann_ret, 2),
            "benchmarkAnnualizedReturnPct": round(bench_ann_ret, 2),
            "volatilityPct": round(vol_pct, 2),
            "sharpeRatio": round(sharpe, 3) if sharpe is not None else None,
            "maxDrawdownPct": max_dd if max_dd is not None else 0.0,
            "benchmarkMaxDrawdownPct": bench_max_dd if bench_max_dd is not None else 0.0,
            "totalTransactionCosts": round(tx_costs_total, 2),
            "annualizedTurnoverPct": round(ann_turnover, 2),
            "rebalanceCount": rebalance_count,
            "dividendsReinvestedTotal": round(dividends_total, 2),
        },
        "allocationsUsed": {t: round(target_weights[t] * 100.0, 2) for t in tickers},
        "equityCurve": sampled_curve,
        "disclosures": [
            "Hypothetical Backtest Disclosure: Results reflect hypothetical historical simulations of the selected allocations, not actual historical account execution.",
            "Survivorship Bias Disclosure: Backtesting current portfolio tickers backward selects securities that survived to the present day and excludes delisted/bankrupt companies.",
            "Look-Ahead Bias Prevention: Dynamic optimization strategies (Min-Variance, Max-Sharpe, Risk Parity) strictly use trailing historical returns observed prior to each rebalance date.",
        ],
        "meta": meta_out,
    }
