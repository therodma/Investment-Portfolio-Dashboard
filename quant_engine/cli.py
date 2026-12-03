"""CLI JSON RPC Dispatcher for Python Quantitative Engine."""

from __future__ import annotations

import json
import sys

from .backtesting import run_historical_backtest
from .benchmark import analyze_benchmark_comparison
from .diversification import analyze_diversification
from .monte_carlo import run_monte_carlo
from .optimization import optimize_portfolio
from .portfolio_analytics import analyze_portfolio_performance
from .risk_metrics import analyze_portfolio_risk
from .scenario_analysis import run_scenario_analysis

HANDLERS = {
    "performance": analyze_portfolio_performance,
    "risk": analyze_portfolio_risk,
    "benchmark": analyze_benchmark_comparison,
    "diversification": analyze_diversification,
    "optimize": optimize_portfolio,
    "backtest": run_historical_backtest,
    "monte_carlo": run_monte_carlo,
    "scenario": run_scenario_analysis,
}


def main() -> None:
    raw = sys.stdin.read()
    if not raw.strip():
        print(json.dumps({"error": "Empty input payload"}))
        sys.exit(1)

    req = json.loads(raw)
    task = req.get("task")
    payload = req.get("payload", {})
    handler = HANDLERS.get(task)
    if handler is None:
        print(json.dumps({"error": f"Unknown quantitative task: {task}"}))
        sys.exit(1)

    result = handler(payload)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
