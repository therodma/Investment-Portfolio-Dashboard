"""Deterministic Quantitative Portfolio Return, Attribution, Dividend & Concentration Analytics."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Dict, List, Optional, Sequence, Tuple

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    align_price_series,
    compute_simple_returns,
    sample_std,
)


def calculate_xirr(cash_flows: List[Tuple[str, float]]) -> Optional[float]:
    """
    Money-Weighted Return (XIRR) via Newton-Raphson with bisection fallback.
    Cash flows: list of (YYYY-MM-DD, amount) where contributions/buys are negative
    and terminal value / withdrawals / dividends are positive.
    Returns annualized rate as decimal (e.g. 0.12 for 12%), or None if insufficient/invalid.
    """
    if len(cash_flows) < 2:
        return None
    has_pos = any(cf > 0 for _, cf in cash_flows)
    has_neg = any(cf < 0 for _, cf in cash_flows)
    if not (has_pos and has_neg):
        return None

    try:
        parsed = sorted(
            [(datetime.strptime(d[:10], "%Y-%m-%d"), float(v)) for d, v in cash_flows],
            key=lambda x: x[0],
        )
    except Exception:
        return None

    t0 = parsed[0][0]
    days = [(dt - t0).days / 365.0 for dt, _ in parsed]
    if max(days) <= 1.0 / 365.0:
        return None

    amounts = [v for _, v in parsed]

    def npv(rate: float) -> float:
        if rate <= -0.9999:
            return float("inf")
        return sum(cf / ((1.0 + rate) ** t) for cf, t in zip(amounts, days))

    def d_npv(rate: float) -> float:
        if rate <= -0.9999:
            return float("inf")
        return sum(-t * cf / ((1.0 + rate) ** (t + 1.0)) for cf, t in zip(amounts, days))

    # Try Newton-Raphson from a few starting guesses
    for guess in (0.10, 0.0, -0.1, 0.25):
        r = guess
        for _ in range(80):
            f = npv(r)
            if abs(f) < 1e-6:
                if -0.99 < r < 10.0:
                    return r
                break
            df = d_npv(r)
            if abs(df) < 1e-12:
                break
            r_next = r - f / df
            if r_next <= -0.999:
                r_next = -0.95
            elif r_next > 10.0:
                r_next = 5.0
            if abs(r_next - r) < 1e-7:
                if -0.99 < r_next < 10.0:
                    return r_next
                break
            r = r_next

    # Bisection fallback over [-0.95, 5.0]
    lo, hi = -0.95, 5.0
    f_lo, f_hi = npv(lo), npv(hi)
    if f_lo * f_hi > 0:
        return None
    for _ in range(100):
        mid = 0.5 * (lo + hi)
        f_mid = npv(mid)
        if abs(f_mid) < 1e-6:
            return mid
        if f_lo * f_mid <= 0:
            hi, f_hi = mid, f_mid
        else:
            lo, f_lo = mid, f_mid
    return 0.5 * (lo + hi)


def compute_hhi(weights: Sequence[float]) -> Tuple[float, float, float]:
    """
    Compute Herfindahl-Hirschman Index (HHI) on a 0..10,000 scale,
    normalized HHI (0..1), and Effective Number of Holdings (1 / sum w_i^2).
    """
    clean = [max(0.0, float(w)) for w in weights if w > 0]
    total = sum(clean)
    if total <= 0 or not clean:
        return 0.0, 0.0, 0.0
    norm_w = [w / total for w in clean]
    sum_sq = sum(w * w for w in norm_w)
    hhi = sum_sq * 10000.0
    n = len(norm_w)
    hhi_norm = ((sum_sq - (1.0 / n)) / (1.0 - (1.0 / n))) if n > 1 else 1.0
    eff_n = (1.0 / sum_sq) if sum_sq > 0 else 0.0
    return round(hhi, 2), round(max(0.0, hhi_norm), 4), round(eff_n, 2)


def build_portfolio_return_series(
    holdings: List[dict],
    series_map: Dict[str, List[dict]],
) -> Tuple[List[str], List[float], Dict[str, List[float]], Dict[str, float], int]:
    """
    Construct weighted daily portfolio return series using current market-value weights
    aligned across common trading days (fixed-weight historical reconstruction).
    Returns: (dates, port_daily_returns, asset_daily_returns, weights_dict, missing_filled)
    """
    if not holdings:
        return [], [], {}, {}, 0

    total_val = sum(float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0))) for h in holdings)
    if total_val <= 0:
        return [], [], {}, {}, 0

    raw_weights: Dict[str, float] = {}
    for h in holdings:
        t = str(h.get("ticker", "")).upper()
        val = float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0)))
        if t and val > 0:
            raw_weights[t] = raw_weights.get(t, 0.0) + val

    tickers = [t for t in raw_weights.keys() if t in series_map and len(series_map[t]) >= 2]
    if not tickers:
        return [], [], {}, {}, 0

    dates, aligned_prices, missing_filled = align_price_series(series_map, tickers, use_adj_close=True)
    if len(dates) < 2:
        return [], [], {}, {}, missing_filled

    active_tickers = list(aligned_prices.keys())
    w_sum = sum(raw_weights[t] for t in active_tickers)
    weights = {t: raw_weights[t] / w_sum for t in active_tickers}

    asset_returns: Dict[str, List[float]] = {
        t: compute_simple_returns(aligned_prices[t]) for t in active_tickers
    }
    n_rets = len(dates) - 1
    port_returns: List[float] = []
    for i in range(n_rets):
        r_p = sum(weights[t] * asset_returns[t][i] for t in active_tickers)
        port_returns.append(r_p)

    return dates, port_returns, asset_returns, weights, missing_filled


def analyze_portfolio_performance(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    transactions: List[dict] = payload.get("transactions", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    dividend_yields: Dict[str, float] = payload.get("dividendYields") or payload.get("dividendYieldMap") or {}
    meta_in: dict = payload.get("meta", {})

    if not holdings:
        return {
            "summary": {
                "totalValue": 0.0,
                "totalCost": 0.0,
                "unrealizedGainLoss": 0.0,
                "unrealizedGainLossPct": 0.0,
                "dailyReturnPct": None,
                "monthlyReturnPct": None,
                "cumulativeReturnPct": None,
                "annualizedReturnPct": None,
                "cagrPct": None,
                "timeWeightedReturnPct": None,
                "moneyWeightedReturnPct": None,
                "mwrStatus": "No holdings or cash flows available.",
                "estimatedAnnualDividendIncome": 0.0,
                "portfolioDividendYieldPct": 0.0,
                "hhi": 0.0,
                "hhiNormalized": 0.0,
                "effectiveHoldings": 0.0,
                "topHoldingWeightPct": 0.0,
                "top3ConcentrationPct": 0.0,
                "concentrationLabel": "Low",
            },
            "assets": [],
            "sectorAllocation": [],
            "returnSeries": [],
            "monthlyReturns": [],
            "methodology": {
                "summary": "Add holdings to compute quantitative return attribution, TWR, MWR, and concentration metrics.",
                "assumptions": [],
                "limitations": [],
            },
            "meta": meta_in,
        }

    total_value = 0.0
    total_cost = 0.0
    holding_items: List[dict] = []
    for h in holdings:
        shares = float(h.get("shares", 0))
        cost_p = float(h.get("purchasePrice", 0))
        curr_p = float(h.get("currentPrice", cost_p))
        val = shares * curr_p
        cost = shares * cost_p
        total_value += val
        total_cost += cost
        holding_items.append({
            "ticker": str(h.get("ticker", "")).upper(),
            "companyName": h.get("companyName", h.get("ticker", "")),
            "sector": h.get("sector", "Other"),
            "shares": shares,
            "costPrice": cost_p,
            "currentPrice": curr_p,
            "marketValue": val,
            "costBasis": cost,
        })

    unrealized_gl = total_value - total_cost
    unrealized_pct = ((unrealized_gl / total_cost) * 100.0) if total_cost > 0 else 0.0

    dates, port_returns, asset_returns, weights, missing_filled = build_portfolio_return_series(holdings, series_map)

    # Time-weighted return & cumulative series
    cumulative_index = [100.0]
    for r in port_returns:
        cumulative_index.append(cumulative_index[-1] * (1.0 + r))

    cumulative_return_pct = (cumulative_index[-1] / 100.0 - 1.0) * 100.0 if port_returns else None
    twr_pct = cumulative_return_pct

    daily_return_pct = (port_returns[-1] * 100.0) if port_returns else None

    monthly_return_pct = None
    if len(port_returns) >= 21:
        m_idx = 1.0
        for r in port_returns[-21:]:
            m_idx *= (1.0 + r)
        monthly_return_pct = (m_idx - 1.0) * 100.0
    elif port_returns:
        monthly_return_pct = cumulative_return_pct

    annualized_return_pct = None
    cagr_pct = None
    if len(port_returns) >= 2 and cumulative_index[-1] > 0:
        years = len(port_returns) / TRADING_DAYS_PER_YEAR
        if years > 0:
            cagr = (cumulative_index[-1] / 100.0) ** (1.0 / years) - 1.0
            annualized_return_pct = cagr * 100.0
            cagr_pct = cagr * 100.0

    # Money-weighted return (XIRR) from transactions if >= 1 historical external flow exists before today
    today_str = datetime.utcnow().strftime("%Y-%m-%d")
    mwr_pct = None
    mwr_status = "Requires dated purchase/deposit transactions prior to today."
    cf_list: List[Tuple[str, float]] = []
    for tx in transactions:
        tx_type = str(tx.get("type", "")).upper()
        tx_date = str(tx.get("date", ""))[:10]
        amt = abs(float(tx.get("amount", 0)))
        if not tx_date or amt <= 0:
            continue
        if tx_type in ("BUY", "DEPOSIT"):
            cf_list.append((tx_date, -amt))
        elif tx_type in ("SELL", "WITHDRAWAL", "DIVIDEND"):
            cf_list.append((tx_date, amt))

    if cf_list and total_value > 0:
        earliest_date = min(d for d, _ in cf_list)
        if earliest_date < today_str:
            cf_list.append((today_str, total_value))
            xirr = calculate_xirr(cf_list)
            if xirr is not None:
                mwr_pct = round(xirr * 100.0, 2)
                mwr_status = f"Computed via XIRR over {len(cf_list) - 1} dated cash flows."
            else:
                mwr_status = "Cash flows did not converge to a unique IRR root."
        else:
            mwr_status = "All recorded transactions occurred today; MWR requires >= 2 distinct dates."

    # Dividend income & yield
    total_div_income = 0.0
    assets_out = []
    sector_totals: Dict[str, float] = {}
    for item in holding_items:
        t = item["ticker"]
        w_pct = (item["marketValue"] / total_value * 100.0) if total_value > 0 else 0.0
        div_y = float(dividend_yields.get(t, 0.0))
        est_div = item["marketValue"] * (div_y / 100.0)
        total_div_income += est_div

        sector_totals[item["sector"]] = sector_totals.get(item["sector"], 0.0) + item["marketValue"]

        rets_t = asset_returns.get(t, [])
        p_ret = None
        ann_ret = None
        ann_vol = None
        contrib = None
        if rets_t:
            prod = 1.0
            for r in rets_t:
                prod *= (1.0 + r)
            p_ret = (prod - 1.0) * 100.0
            yrs_t = len(rets_t) / TRADING_DAYS_PER_YEAR
            ann_ret = ((prod ** (1.0 / yrs_t)) - 1.0) * 100.0 if yrs_t > 0 and prod > 0 else None
            ann_vol = sample_std(rets_t) * math.sqrt(TRADING_DAYS_PER_YEAR) * 100.0
            contrib = (w_pct / 100.0) * p_ret

        unreal_t = item["marketValue"] - item["costBasis"]
        unreal_t_pct = (unreal_t / item["costBasis"] * 100.0) if item["costBasis"] > 0 else 0.0

        assets_out.append({
            "ticker": t,
            "companyName": item["companyName"],
            "sector": item["sector"],
            "weightPct": round(w_pct, 2),
            "marketValue": round(item["marketValue"], 2),
            "costBasis": round(item["costBasis"], 2),
            "unrealizedGainLoss": round(unreal_t, 2),
            "unrealizedReturnPct": round(unreal_t_pct, 2),
            "periodReturnPct": round(p_ret, 2) if p_ret is not None else None,
            "annualizedReturnPct": round(ann_ret, 2) if ann_ret is not None else None,
            "annualizedVolatilityPct": round(ann_vol, 2) if ann_vol is not None else None,
            "dividendYieldPct": round(div_y, 2),
            "estimatedAnnualDividendIncome": round(est_div, 2),
            "contributionToReturnPct": round(contrib, 2) if contrib is not None else None,
        })

    assets_out.sort(key=lambda x: x["weightPct"], reverse=True)
    port_div_yield_pct = (total_div_income / total_value * 100.0) if total_value > 0 else 0.0

    weights_pct_list = [a["weightPct"] for a in assets_out]
    hhi, hhi_norm, eff_n = compute_hhi(weights_pct_list)
    top_weight = weights_pct_list[0] if weights_pct_list else 0.0
    top3_weight = sum(weights_pct_list[:3])
    conc_label = "High" if (hhi >= 2500 or top_weight >= 35) else ("Moderate" if hhi >= 1500 else "Low")

    sector_alloc = [
        {
            "sector": sec,
            "value": round(val, 2),
            "weightPct": round((val / total_value * 100.0) if total_value > 0 else 0.0, 2),
        }
        for sec, val in sorted(sector_totals.items(), key=lambda x: x[1], reverse=True)
    ]

    # Return series for chart (downsample cleanly if > 400 points to keep payload crisp, preserving endpoints)
    return_series = []
    if dates and len(cumulative_index) == len(dates):
        step = max(1, len(dates) // 300)
        for idx in range(0, len(dates), step):
            dr = (port_returns[idx - 1] * 100.0) if idx > 0 else 0.0
            return_series.append({
                "date": dates[idx],
                "portfolioIndex": round(cumulative_index[idx], 4),
                "dailyReturnPct": round(dr, 4),
                "cumulativeReturnPct": round(cumulative_index[idx] - 100.0, 2),
            })
        if (len(dates) - 1) % step != 0:
            last_i = len(dates) - 1
            return_series.append({
                "date": dates[last_i],
                "portfolioIndex": round(cumulative_index[last_i], 4),
                "dailyReturnPct": round(port_returns[-1] * 100.0, 4),
                "cumulativeReturnPct": round(cumulative_index[last_i] - 100.0, 2),
            })

    # Monthly return aggregation from daily returns
    monthly_buckets: Dict[Tuple[int, int], float] = {}
    for idx in range(len(port_returns)):
        d_str = dates[idx + 1]
        yr = int(d_str[:4])
        mo = int(d_str[5:7])
        key = (yr, mo)
        monthly_buckets[key] = monthly_buckets.get(key, 1.0) * (1.0 + port_returns[idx])

    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    monthly_returns = [
        {
            "year": yr,
            "month": mo,
            "label": f"{month_names[mo - 1]} {yr}",
            "returnPct": round((factor - 1.0) * 100.0, 2),
        }
        for (yr, mo), factor in sorted(monthly_buckets.items())
    ][-24:]

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(dates)
    meta_out["startDate"] = dates[0] if dates else None
    meta_out["endDate"] = dates[-1] if dates else None
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "summary": {
            "totalValue": round(total_value, 2),
            "totalCost": round(total_cost, 2),
            "unrealizedGainLoss": round(unrealized_gl, 2),
            "unrealizedGainLossPct": round(unrealized_pct, 2),
            "dailyReturnPct": round(daily_return_pct, 3) if daily_return_pct is not None else None,
            "monthlyReturnPct": round(monthly_return_pct, 2) if monthly_return_pct is not None else None,
            "cumulativeReturnPct": round(cumulative_return_pct, 2) if cumulative_return_pct is not None else None,
            "annualizedReturnPct": round(annualized_return_pct, 2) if annualized_return_pct is not None else None,
            "cagrPct": round(cagr_pct, 2) if cagr_pct is not None else None,
            "timeWeightedReturnPct": round(twr_pct, 2) if twr_pct is not None else None,
            "moneyWeightedReturnPct": mwr_pct,
            "mwrStatus": mwr_status,
            "estimatedAnnualDividendIncome": round(total_div_income, 2),
            "portfolioDividendYieldPct": round(port_div_yield_pct, 2),
            "hhi": hhi,
            "hhiNormalized": hhi_norm,
            "effectiveHoldings": eff_n,
            "topHoldingWeightPct": round(top_weight, 2),
            "top3ConcentrationPct": round(top3_weight, 2),
            "concentrationLabel": conc_label,
        },
        "assets": assets_out,
        "sectorAllocation": sector_alloc,
        "returnSeries": return_series,
        "monthlyReturns": monthly_returns,
        "methodology": {
            "summary": (
                "Historical portfolio returns use dividend- and split-adjusted daily close prices aligned on common trading days "
                "using current market-value weights. Time-Weighted Return (TWR) compounds daily sub-period returns free of cash-flow timing bias; "
                "Money-Weighted Return (MWR) solves for Internal Rate of Return (XIRR) across dated cash flows."
            ),
            "assumptions": [
                "Adjusted close prices implicitly assume dividend reinvestment and corporate split normalization.",
                "Historical return reconstruction holds current position weights constant across the lookback window unless evaluated in the Backtester.",
                "252 trading days per year is used for annualized scaling.",
            ],
            "limitations": [
                "MWR (XIRR) requires dated buy/deposit/withdrawal transactions across >= 2 distinct calendar dates.",
                "If a holding IPO'd more recently than the selected lookback start, the aligned window begins at the latest listing date.",
            ],
        },
        "meta": meta_out,
    }
