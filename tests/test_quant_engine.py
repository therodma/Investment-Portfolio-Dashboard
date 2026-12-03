"""Comprehensive Automated Unit & Quantitative Validation Suite."""

import math
import unittest
from datetime import datetime, timedelta

from quant_engine.backtesting import run_historical_backtest
from quant_engine.benchmark import analyze_benchmark_comparison
from quant_engine.diversification import analyze_diversification
from quant_engine.monte_carlo import run_monte_carlo
from quant_engine.optimization import optimize_portfolio, project_capped_simplex
from quant_engine.portfolio_analytics import (
    analyze_portfolio_performance,
    calculate_xirr,
    compute_hhi,
)
from quant_engine.risk_metrics import analyze_portfolio_risk, compute_drawdown_stats
from quant_engine.scenario_analysis import run_scenario_analysis


def _make_series(start_date: str, daily_returns: list[float], start_price: float = 100.0) -> list[dict]:
    dt = datetime.strptime(start_date, "%Y-%m-%d")
    bars = [{"date": dt.strftime("%Y-%m-%d"), "close": round(start_price, 4), "adjClose": round(start_price, 6)}]
    price = start_price
    for r in daily_returns:
        dt += timedelta(days=1)
        while dt.weekday() >= 5:
            dt += timedelta(days=1)
        price *= 1.0 + r
        bars.append({"date": dt.strftime("%Y-%m-%d"), "close": round(price, 4), "adjClose": round(price, 6)})
    return bars


class TestPortfolioMathAndRisk(unittest.TestCase):
    def setUp(self) -> None:
        # 120 synthetic trading days with realistic non-zero oscillations
        mkt_rets = [0.008 if i % 3 != 0 else -0.009 for i in range(120)]
        a_rets = [1.5 * r + 0.0004 for r in mkt_rets]
        b_rets = [-0.6 * r + 0.0006 for r in mkt_rets]
        c_rets = [0.0005 + (0.004 if i % 2 == 0 else -0.002) for i in range(120)]

        self.series_map = {
            "SPY": _make_series("2025-01-02", mkt_rets, 400.0),
            "AAA": _make_series("2025-01-02", a_rets, 100.0),
            "BBB": _make_series("2025-01-02", b_rets, 100.0),
            "CCC": _make_series("2025-01-02", c_rets, 100.0),
        }
        self.holdings = [
            {
                "ticker": "AAA",
                "companyName": "Alpha Inc",
                "sector": "Technology",
                "shares": 50,
                "purchasePrice": 95.0,
                "currentPrice": self.series_map["AAA"][-1]["close"],
            },
            {
                "ticker": "BBB",
                "companyName": "Beta Health",
                "sector": "Healthcare",
                "shares": 30,
                "purchasePrice": 98.0,
                "currentPrice": self.series_map["BBB"][-1]["close"],
            },
            {
                "ticker": "CCC",
                "companyName": "Gamma Energy",
                "sector": "Energy",
                "shares": 20,
                "purchasePrice": 99.0,
                "currentPrice": self.series_map["CCC"][-1]["close"],
            },
        ]

    def test_xirr_exact_rate(self):
        # Invest $1000 on 2023-01-01, grow 10%/yr for 2 years -> $1210 on 2025-01-01 (731 days)
        irr = calculate_xirr([("2023-01-01", -1000.0), ("2025-01-01", 1210.0)])
        self.assertIsNotNone(irr)
        self.assertAlmostEqual(irr, 0.10, delta=0.002)
        # Single cash flow should return None safely
        self.assertIsNone(calculate_xirr([("2024-01-01", -1000.0)]))

    def test_hhi_and_concentration(self):
        hhi_eq, norm_eq, eff_eq = compute_hhi([0.25, 0.25, 0.25, 0.25])
        self.assertAlmostEqual(hhi_eq, 2500.0, places=3)
        self.assertAlmostEqual(norm_eq, 0.0, places=3)
        self.assertAlmostEqual(eff_eq, 4.0, places=3)

        hhi_one, norm_one, eff_one = compute_hhi([1.0])
        self.assertAlmostEqual(hhi_one, 10000.0, places=3)
        self.assertAlmostEqual(norm_one, 1.0, places=3)
        self.assertAlmostEqual(eff_one, 1.0, places=3)

    def test_performance_engine(self):
        res = analyze_portfolio_performance({
            "holdings": self.holdings,
            "transactions": [
                {"type": "DEPOSIT", "date": "2025-01-02", "amount": 9500.0},
            ],
            "seriesMap": self.series_map,
            "dividendYieldMap": {"AAA": 0.5, "BBB": 2.0, "CCC": 3.0},
        })
        s = res["summary"]
        self.assertGreater(s["totalValue"], 0)
        self.assertIsNotNone(s["cumulativeReturnPct"])
        self.assertIsNotNone(s["cagrPct"])
        self.assertIsNotNone(s["moneyWeightedReturnPct"])
        self.assertAlmostEqual(sum(a["weightPct"] for a in res["assets"]), 100.0, delta=0.2)
        self.assertGreater(s["portfolioDividendYieldPct"], 0)

    def test_drawdown_exact_peak_trough_recovery(self):
        dates = ["2025-01-01", "2025-01-02", "2025-01-03", "2025-01-06", "2025-01-07"]
        # 1.0 -> 1.10 -> 0.88 (-20% from 1.10) -> 0.99 -> 1.10 (full recovery)
        rets = [0.10, -0.20, 0.125, 1.10 / 0.99 - 1.0]
        series, mdd, peak_d, trough_d, rec_d, curr_dd = compute_drawdown_stats(dates, rets)
        self.assertAlmostEqual(mdd, -20.0, places=2)
        self.assertEqual(peak_d, "2025-01-02")
        self.assertEqual(trough_d, "2025-01-03")
        self.assertEqual(rec_d, "2025-01-07")
        self.assertAlmostEqual(curr_dd, 0.0, places=2)
        self.assertEqual(len(series), 5)

    def test_risk_metrics_and_levered_beta(self):
        # Portfolio 100% in AAA which has beta 1.5 relative to SPY (+ noise=0)
        res = analyze_portfolio_risk({
            "holdings": [self.holdings[0]],
            "seriesMap": self.series_map,
            "benchmark": "SPY",
            "riskFreeRatePct": 4.0,
            "confidenceLevel": 0.95,
        })
        m = res["metrics"]
        self.assertAlmostEqual(m["beta"], 1.5, delta=0.05)
        self.assertGreater(m["annualizedVolatilityPct"], 0)
        self.assertGreaterEqual(m["historicalVarPct"], 0)
        self.assertGreaterEqual(m["historicalCvarPct"], m["historicalVarPct"])
        self.assertGreater(m["parametricCvarPct"], m["parametricVarPct"])
        self.assertIsNotNone(m["sharpeRatio"])
        self.assertIsNotNone(m["sortinoRatio"])
        self.assertIsNotNone(m["treynorRatio"])

    def test_benchmark_comparison(self):
        res = analyze_benchmark_comparison({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "benchmark": "SPY",
            "benchmarkName": "S&P 500 (SPY)",
            "riskFreeRatePct": 4.0,
        })
        self.assertGreater(len(res["series"]), 50)
        self.assertGreater(len(res["rollingSeries"]), 10)
        self.assertIsNotNone(res["metrics"]["upCapturePct"])
        self.assertIsNotNone(res["metrics"]["downCapturePct"])

    def test_diversification_euler_risk_identity(self):
        res = analyze_diversification({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
        })
        # Diagonal correlation must be 1.0
        for i in range(len(res["tickers"])):
            self.assertAlmostEqual(res["correlationMatrix"][i][i], 1.0, places=4)
        # Sum of Percentage Risk Contributions must equal 100%
        total_prc = sum(r["riskContributionPct"] for r in res["riskContributions"])
        self.assertAlmostEqual(total_prc, 100.0, delta=0.2)
        # AAA and BBB are negatively correlated (-1.5 vs +0.6 of mkt) => high diversification ratio
        self.assertGreater(res["summary"]["diversificationRatio"], 1.1)

    def test_mpt_optimization_constraints_and_frontier(self):
        w_proj = project_capped_simplex([0.8, 0.2, 0.0], upper=0.45)
        self.assertAlmostEqual(sum(w_proj), 1.0, places=6)
        self.assertTrue(all(0 <= x <= 0.45 + 1e-6 for x in w_proj))

        res = optimize_portfolio({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "riskFreeRatePct": 4.0,
            "maxWeightPct": 45.0,
        })
        self.assertGreaterEqual(len(res["efficientFrontier"]), 4)
        res_wide = optimize_portfolio({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "riskFreeRatePct": 4.0,
            "maxWeightPct": 85.0,
        })
        self.assertGreaterEqual(len(res_wide["efficientFrontier"]), 8)
        for strat_key in ("minVariance", "maxSharpe", "equalWeight", "riskParity"):
            strat = res[strat_key]
            w_vals = list(strat["weights"].values())
            self.assertAlmostEqual(sum(w_vals), 100.0, delta=0.5)
            self.assertTrue(all(w >= -0.01 and w <= 45.1 for w in w_vals))
        self.assertGreaterEqual(res["maxSharpe"]["sharpeRatio"], res["minVariance"]["sharpeRatio"] - 0.05)

    def test_backtest_lookahead_free_and_dividends(self):
        divs = {"AAA": [{"date": self.series_map["AAA"][30]["date"], "amount": 2.5}]}
        res_reinv = run_historical_backtest({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "dividendsMap": divs,
            "benchmarkTicker": "SPY",
            "initialCapital": 10000,
            "rebalanceFrequency": "monthly",
            "strategy": "equal_weight",
            "recurringContribution": 100,
            "transactionCostBps": 5,
            "reinvestDividends": True,
        })
        res_noreinv = run_historical_backtest({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "dividendsMap": divs,
            "benchmarkTicker": "SPY",
            "initialCapital": 10000,
            "rebalanceFrequency": "monthly",
            "strategy": "equal_weight",
            "recurringContribution": 100,
            "transactionCostBps": 5,
            "reinvestDividends": False,
        })
        self.assertGreater(res_reinv["summary"]["dividendsReinvestedTotal"], 0)
        self.assertGreater(res_reinv["summary"]["finalValue"], res_noreinv["summary"]["finalValue"])
        self.assertGreater(res_reinv["summary"]["totalTransactionCosts"], 0)

    def test_monte_carlo_seed_determinism_and_percentiles(self):
        payload = {
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "initialValue": 25000,
            "horizonYears": 10,
            "simulations": 1000,
            "monthlyContribution": 250,
            "seed": 12345,
            "goalAmount": 60000,
            "adjustForInflation": False,
        }
        r1 = run_monte_carlo(payload)
        r2 = run_monte_carlo(payload)
        self.assertEqual(r1["summary"]["medianTerminalValue"], r2["summary"]["medianTerminalValue"])
        self.assertLessEqual(r1["summary"]["p5"], r1["summary"]["p25"])
        self.assertLessEqual(r1["summary"]["p25"], r1["summary"]["p50"])
        self.assertLessEqual(r1["summary"]["p50"], r1["summary"]["p75"])
        self.assertLessEqual(r1["summary"]["p75"], r1["summary"]["p95"])

        r_inf = run_monte_carlo({**payload, "adjustForInflation": True, "inflationRatePct": 3.0})
        self.assertLess(r_inf["summary"]["medianTerminalValue"], r1["summary"]["medianTerminalValue"])

    def test_scenario_direct_vs_beta(self):
        res_preset = run_scenario_analysis({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "scenarioType": "preset",
            "presetId": "broad_market_drop",
        })
        self.assertEqual(res_preset["methodClassification"], "Beta-Implied Factor Shock")
        self.assertLess(res_preset["projectedPortfolioValue"], res_preset["currentPortfolioValue"])

        res_custom = run_scenario_analysis({
            "holdings": self.holdings,
            "seriesMap": self.series_map,
            "scenarioType": "custom",
            "customShocks": {"tickerShocksPct": {"AAA": -25.0}},
        })
        aaa_row = next(h for h in res_custom["holdingsImpact"] if h["ticker"] == "AAA")
        self.assertAlmostEqual(aaa_row["shockAppliedPct"], -25.0, places=2)

    def test_edge_cases_empty_and_zero_vol(self):
        empty_perf = analyze_portfolio_performance({"holdings": [], "seriesMap": {}})
        self.assertEqual(empty_perf["summary"]["totalValue"], 0.0)
        self.assertIsNone(empty_perf["summary"]["cagrPct"])

        flat_series = {"FLAT": _make_series("2025-01-02", [0.0] * 30, 50.0)}
        flat_risk = analyze_portfolio_risk({
            "holdings": [{"ticker": "FLAT", "shares": 10, "currentPrice": 50.0, "purchasePrice": 50.0}],
            "seriesMap": flat_series,
            "benchmark": "FLAT",
        })
        self.assertEqual(flat_risk["metrics"]["annualizedVolatilityPct"], 0.0)
        self.assertIsNone(flat_risk["metrics"]["sharpeRatio"])


if __name__ == "__main__":
    unittest.main()
