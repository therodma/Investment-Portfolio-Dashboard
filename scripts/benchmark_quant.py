"""Reproducible Runtime Benchmark Script for the Python Quantitative Engine."""

import math
import random
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from quant_engine.backtesting import run_historical_backtest
from quant_engine.diversification import analyze_diversification
from quant_engine.monte_carlo import run_monte_carlo
from quant_engine.optimization import optimize_portfolio


def build_synthetic_dataset(n_assets: int, n_days: int = 504):
    rng = random.Random(77)
    start = datetime(2024, 1, 2)
    dates = []
    dt = start
    while len(dates) <= n_days:
        if dt.weekday() < 5:
            dates.append(dt.strftime("%Y-%m-%d"))
        dt += timedelta(days=1)

    series_map = {}
    holdings = []
    for a in range(n_assets):
        ticker = f"AST{a:02d}"
        price = 100.0
        bars = [{"date": dates[0], "close": price, "adjClose": price}]
        for d in dates[1:]:
            r = 0.0003 + rng.gauss(0.0, 0.015)
            price *= 1.0 + r
            bars.append({"date": d, "close": round(price, 4), "adjClose": round(price, 4)})
        series_map[ticker] = bars
        holdings.append({
            "ticker": ticker,
            "companyName": f"Asset {a}",
            "sector": "Equities",
            "shares": 10.0,
            "purchasePrice": 100.0,
            "currentPrice": round(price, 4),
        })

    # Add SPY benchmark
    p = 400.0
    spy_bars = [{"date": dates[0], "close": p, "adjClose": p}]
    for d in dates[1:]:
        p *= 1.0 + 0.0004 + rng.gauss(0.0, 0.01)
        spy_bars.append({"date": d, "close": round(p, 4), "adjClose": round(p, 4)})
    series_map["SPY"] = spy_bars

    return holdings, series_map, dates[0], dates[-1]


def main():
    print("=== Quantitative Engine Reproducible Benchmark (Python 3.11 stdlib) ===")
    for n_assets in (5, 20, 50):
        holdings, series_map, _, _ = build_synthetic_dataset(n_assets, n_days=504)

        t0 = time.perf_counter()
        analyze_diversification({"holdings": holdings, "seriesMap": series_map})
        t_div = (time.perf_counter() - t0) * 1000.0

        t0 = time.perf_counter()
        optimize_portfolio({"holdings": holdings, "seriesMap": series_map, "maxWeightPct": 40.0})
        t_opt = (time.perf_counter() - t0) * 1000.0

        t0 = time.perf_counter()
        run_historical_backtest({
            "holdings": holdings,
            "seriesMap": series_map,
            "dividendsMap": {},
            "benchmarkTicker": "SPY",
            "initialCapital": 10000.0,
            "rebalanceFrequency": "quarterly",
            "strategy": "equal_weight",
        })
        t_bt = (time.perf_counter() - t0) * 1000.0

        print(f"Assets={n_assets:2d} (504d) | Correlation/MCR: {t_div:7.2f} ms | MPT Frontier: {t_opt:7.2f} ms | Backtest: {t_bt:7.2f} ms")

    holdings5, series5, _, _ = build_synthetic_dataset(5, n_days=504)
    for sims in (1000, 5000, 10000):
        t0 = time.perf_counter()
        res = run_monte_carlo({
            "holdings": holdings5,
            "seriesMap": series5,
            "initialValue": 25000.0,
            "horizonYears": 10,
            "simulations": sims,
            "monthlyContribution": 250.0,
            "seed": 42,
        })
        elapsed = (time.perf_counter() - t0) * 1000.0
        print(f"Monte Carlo (5 assets, 10Y monthly, {sims:5d} paths): {elapsed:7.2f} ms | Median: ${res['summary']['medianTerminalValue']:,.2f}")


if __name__ == "__main__":
    main()
