"""Scenario Analysis, Hypothetical Shocks & Historical Crisis Stress Testing."""

from __future__ import annotations

from typing import Dict, List, Optional

from .data_processing import (
    align_price_series,
    compute_simple_returns,
    covariance,
    sample_variance,
)

PRESET_SCENARIOS: Dict[str, dict] = {
    "broad_market_drop": {
        "name": "Broad Market Correction (-15%)",
        "method": "Beta-Implied Factor Shock",
        "description": "Applies a -15% market shock scaled by each asset's historical OLS Beta relative to SPY.",
        "marketShockPct": -15.0,
        "sectorShocksPct": {},
    },
    "tech_selloff": {
        "name": "Technology Sector Selloff (-20%)",
        "method": "Hypothetical Price Shock",
        "description": "Direct -20% price shock to Technology & Tech Growth holdings, with -4% spillover to Broad Market ETFs.",
        "marketShockPct": 0.0,
        "sectorShocksPct": {"Technology": -20.0, "Tech Growth ETF": -20.0, "Broad Market ETF": -4.0},
    },
    "rate_hike": {
        "name": "Interest Rate Hike Shock (+150 bps)",
        "method": "Hypothetical Price Shock",
        "description": "Illustrative equity valuation compression (-12% Technology/Growth, -8% Consumer Cyclical, +2% Financials, -6% Broad Equities).",
        "marketShockPct": -6.0,
        "sectorShocksPct": {"Technology": -12.0, "Tech Growth ETF": -12.0, "Consumer Cyclical": -8.0, "Financials": 2.0},
    },
    "rate_cut": {
        "name": "Interest Rate Cut Rally (-100 bps)",
        "method": "Hypothetical Price Shock",
        "description": "Illustrative duration-sensitive equity expansion (+12% Technology, +9% Consumer Cyclical, +7% Broad Market).",
        "marketShockPct": 7.0,
        "sectorShocksPct": {"Technology": 12.0, "Tech Growth ETF": 12.0, "Consumer Cyclical": 9.0},
    },
    "recession_decline": {
        "name": "Recession Market Contraction (-25%)",
        "method": "Beta-Implied Factor Shock",
        "description": "Applies a -25% equity market contraction scaled by historical asset Betas to SPY.",
        "marketShockPct": -25.0,
        "sectorShocksPct": {"Consumer Staples": -10.0, "Healthcare": -12.0},
    },
    "volatility_spike": {
        "name": "Volatility Regime Spike (VIX > 40)",
        "method": "Beta-Implied Factor Shock",
        "description": "High-volatility deleveraging shock (-12% broad market factor scaled by asset Beta).",
        "marketShockPct": -12.0,
        "sectorShocksPct": {},
    },
}

HISTORICAL_CRISES: Dict[str, dict] = {
    "gfc_2008": {
        "name": "2008 Global Financial Crisis",
        "startDate": "2007-10-09",
        "endDate": "2009-03-09",
        "description": "Actual peak-to-trough market replay across the 2007-2009 financial crisis.",
    },
    "covid_2020": {
        "name": "2020 COVID-19 Market Crash",
        "startDate": "2020-02-19",
        "endDate": "2020-03-23",
        "description": "Actual peak-to-trough pandemic liquidity selloff (Feb-Mar 2020).",
    },
    "downturn_2022": {
        "name": "2022 Inflation & Rate Tightening Bear Market",
        "startDate": "2022-01-03",
        "endDate": "2022-10-12",
        "description": "Actual 2022 equity & duration drawdown during aggressive Federal Reserve tightening.",
    },
}


def run_scenario_analysis(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    benchmark_ticker: str = str(payload.get("benchmark", "SPY")).upper()
    scenario_type: str = str(payload.get("scenarioType", "preset")).lower()
    preset_id: str = str(payload.get("presetId", "broad_market_drop"))
    custom_shocks: dict = payload.get("customShocks") or {}
    crisis_id: str = str(payload.get("historicalCrisisId", "covid_2020"))

    total_val = sum(float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0))) for h in holdings)
    if not holdings or total_val <= 0:
        return {
            "scenarioName": "No Active Holdings",
            "methodClassification": "Hypothetical Price Shock",
            "description": "Add positions to your portfolio to model stress scenarios.",
            "methodologyNote": "",
            "currentPortfolioValue": 0.0,
            "projectedPortfolioValue": 0.0,
            "dollarImpact": 0.0,
            "percentImpact": 0.0,
            "holdingsImpact": [],
            "sectorImpact": [],
        }

    # Historical Crisis Replay
    if scenario_type == "historical":
        crisis = HISTORICAL_CRISES.get(crisis_id, HISTORICAL_CRISES["covid_2020"])
        start_d = crisis["startDate"]
        end_d = crisis["endDate"]
        holdings_impact = []
        sector_agg: Dict[str, dict] = {}
        unavailable: List[str] = []
        projected_total = 0.0

        for h in holdings:
            t = str(h.get("ticker", "")).upper()
            sec = h.get("sector", "Other")
            curr_val = float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0)))
            bars = [b for b in series_map.get(t, []) if start_d <= b.get("date", "") <= end_d]
            if len(bars) >= 2:
                p0 = float(bars[0].get("adjClose") or bars[0].get("close") or 0)
                p1 = float(bars[-1].get("adjClose") or bars[-1].get("close") or 0)
                pct_chg = ((p1 / p0) - 1.0) * 100.0 if p0 > 0 else 0.0
                basis = f"Actual price return ({bars[0]['date']} -> {bars[-1]['date']})"
            else:
                pct_chg = 0.0
                unavailable.append(t)
                basis = f"Unavailable during {start_d} to {end_d} (asset not yet listed; 0% assumed)"

            proj_val = max(0.0, curr_val * (1.0 + pct_chg / 100.0))
            projected_total += proj_val
            d_chg = proj_val - curr_val

            holdings_impact.append({
                "ticker": t,
                "companyName": h.get("companyName", t),
                "sector": sec,
                "currentValue": round(curr_val, 2),
                "projectedValue": round(proj_val, 2),
                "dollarChange": round(d_chg, 2),
                "shockAppliedPct": round(pct_chg, 2),
                "betaUsed": None,
                "basis": basis,
            })

            s_entry = sector_agg.setdefault(sec, {"current": 0.0, "projected": 0.0})
            s_entry["current"] += curr_val
            s_entry["projected"] += proj_val

        dollar_imp = projected_total - total_val
        pct_imp = (dollar_imp / total_val * 100.0) if total_val > 0 else 0.0
        sector_impact = [
            {
                "sector": s,
                "currentValue": round(v["current"], 2),
                "projectedValue": round(v["projected"], 2),
                "dollarChange": round(v["projected"] - v["current"], 2),
                "percentChange": round(((v["projected"] / v["current"]) - 1.0) * 100.0, 2) if v["current"] > 0 else 0.0,
            }
            for s, v in sorted(sector_agg.items(), key=lambda x: x[1]["current"], reverse=True)
        ]

        return {
            "scenarioName": crisis["name"],
            "methodClassification": "Historical Replay",
            "description": crisis["description"],
            "methodologyNote": (
                f"Uses actual dividend- and split-adjusted closing prices from {start_d} to {end_d}. "
                "Securities not publicly traded during that historical period are explicitly flagged as unavailable."
            ),
            "currentPortfolioValue": round(total_val, 2),
            "projectedPortfolioValue": round(projected_total, 2),
            "dollarImpact": round(dollar_imp, 2),
            "percentImpact": round(pct_imp, 2),
            "holdingsImpact": holdings_impact,
            "sectorImpact": sector_impact,
            "unavailableTickers": unavailable,
            "crisisPeriod": {"startDate": start_d, "endDate": end_d},
        }

    # Estimate pairwise betas to SPY for beta-implied factor shocks
    betas: Dict[str, Optional[float]] = {}
    bench_bars = series_map.get(benchmark_ticker, [])
    if len(bench_bars) >= 10:
        for h in holdings:
            t = str(h.get("ticker", "")).upper()
            if t == benchmark_ticker:
                betas[t] = 1.0
                continue
            if t in series_map and len(series_map[t]) >= 10:
                d_al, p_al, _ = align_price_series(series_map, [t, benchmark_ticker], use_adj_close=True)
                if len(d_al) >= 10:
                    rt = compute_simple_returns(p_al[t])
                    rb = compute_simple_returns(p_al[benchmark_ticker])
                    vb = sample_variance(rb)
                    betas[t] = (covariance(rt, rb) / vb) if vb > 1e-12 else 1.0

    if scenario_type == "preset":
        preset = PRESET_SCENARIOS.get(preset_id, PRESET_SCENARIOS["broad_market_drop"])
        scenario_name = preset["name"]
        method_class = preset["method"]
        description = preset["description"]
        market_shock = float(preset.get("marketShockPct", 0.0))
        sector_shocks = {k: float(v) for k, v in (preset.get("sectorShocksPct") or {}).items()}
        ticker_shocks: Dict[str, float] = {}
    else:
        scenario_name = "Custom Multi-Factor Shock"
        market_shock = float(custom_shocks.get("marketShockPct") or 0.0)
        sector_shocks = {k: float(v) for k, v in (custom_shocks.get("sectorShocksPct") or {}).items()}
        ticker_shocks = {k.upper(): float(v) for k, v in (custom_shocks.get("tickerShocksPct") or {}).items()}
        method_class = "Beta-Implied Factor Shock" if (market_shock != 0.0 and not ticker_shocks) else "Hypothetical Price Shock"
        description = "User-defined custom stress shock across individual assets, sectors, and/or broad market factor."

    holdings_impact = []
    sector_agg = {}
    projected_total = 0.0

    for h in holdings:
        t = str(h.get("ticker", "")).upper()
        sec = h.get("sector", "Other")
        curr_val = float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0)))
        b_val = betas.get(t)

        if t in ticker_shocks:
            shock_pct = ticker_shocks[t]
            basis = "Direct ticker hypothetical shock"
        elif sec in sector_shocks:
            shock_pct = sector_shocks[sec]
            basis = f"Direct sector shock ({sec})"
        elif market_shock != 0.0 and b_val is not None:
            shock_pct = market_shock * b_val
            basis = f"Beta-implied ({b_val:.2f} × {market_shock:+.1f}% market)"
        else:
            shock_pct = market_shock
            basis = "Uniform hypothetical market shock"

        proj_val = max(0.0, curr_val * (1.0 + shock_pct / 100.0))
        projected_total += proj_val
        d_chg = proj_val - curr_val

        holdings_impact.append({
            "ticker": t,
            "companyName": h.get("companyName", t),
            "sector": sec,
            "currentValue": round(curr_val, 2),
            "projectedValue": round(proj_val, 2),
            "dollarChange": round(d_chg, 2),
            "shockAppliedPct": round(shock_pct, 2),
            "betaUsed": round(b_val, 3) if b_val is not None else None,
            "basis": basis,
        })

        s_entry = sector_agg.setdefault(sec, {"current": 0.0, "projected": 0.0})
        s_entry["current"] += curr_val
        s_entry["projected"] += proj_val

    dollar_imp = projected_total - total_val
    pct_imp = (dollar_imp / total_val * 100.0) if total_val > 0 else 0.0
    sector_impact = [
        {
            "sector": s,
            "currentValue": round(v["current"], 2),
            "projectedValue": round(v["projected"], 2),
            "dollarChange": round(v["projected"] - v["current"], 2),
            "percentChange": round(((v["projected"] / v["current"]) - 1.0) * 100.0, 2) if v["current"] > 0 else 0.0,
        }
        for s, v in sorted(sector_agg.items(), key=lambda x: x[1]["current"], reverse=True)
    ]

    return {
        "scenarioName": scenario_name,
        "methodClassification": method_class,
        "description": description,
        "methodologyNote": (
            "Hypothetical Price Shocks apply user/scenario percentage overrides directly. "
            "Beta-Implied Factor Shocks multiply the broad market shock by each holding's empirical OLS Beta to SPY."
        ),
        "currentPortfolioValue": round(total_val, 2),
        "projectedPortfolioValue": round(projected_total, 2),
        "dollarImpact": round(dollar_imp, 2),
        "percentImpact": round(pct_imp, 2),
        "holdingsImpact": holdings_impact,
        "sectorImpact": sector_impact,
    }
