"""Asset Correlation, Covariance, Rolling Correlation & Risk Contribution Engine."""

from __future__ import annotations

import math
from typing import Dict, List

from .data_processing import (
    TRADING_DAYS_PER_YEAR,
    compute_correlation_matrix,
    compute_covariance_matrix,
    correlation,
    mat_vec,
    quad_form,
    sample_std,
)
from .portfolio_analytics import build_portfolio_return_series


def analyze_diversification(payload: dict) -> dict:
    holdings: List[dict] = payload.get("holdings", [])
    series_map: Dict[str, List[dict]] = payload.get("seriesMap", {})
    meta_in: dict = payload.get("meta", {})

    dates, _, asset_returns, weights, missing_filled = build_portfolio_return_series(holdings, series_map)
    tickers = list(weights.keys())

    if not tickers or len(dates) < 3:
        return {
            "tickers": tickers,
            "correlationMatrix": [],
            "covarianceMatrixAnnualized": [],
            "rollingCorrelations": [],
            "riskContributions": [],
            "summary": {
                "portfolioVolatilityPct": 0.0,
                "weightedAvgVolatilityPct": 0.0,
                "diversificationBenefitPct": 0.0,
                "diversificationRatio": 1.0,
                "averagePairwiseCorrelation": None,
                "highlyCorrelatedPairs": [],
                "sectorConcentration": [],
            },
            "education": (
                "Owning multiple tickers does not guarantee diversification if those companies share common "
                "macroeconomic or sector risk factors (e.g., owning five mega-cap semiconductor or software stocks). "
                "True diversification requires assets whose return streams exhibit low or negative pairwise correlation."
            ),
            "meta": meta_in,
        }

    ret_matrix = [asset_returns[t] for t in tickers]
    w_vec = [weights[t] for t in tickers]

    corr_mat = compute_correlation_matrix(ret_matrix)
    cov_ann = compute_covariance_matrix(ret_matrix, annualize=True)

    port_var = max(0.0, quad_form(w_vec, cov_ann))
    port_vol = math.sqrt(port_var)
    sigma_w = mat_vec(cov_ann, w_vec)

    standalone_vols = [math.sqrt(max(0.0, cov_ann[i][i])) for i in range(len(tickers))]
    weighted_avg_vol = sum(w_vec[i] * standalone_vols[i] for i in range(len(tickers)))
    div_ratio = (weighted_avg_vol / port_vol) if port_vol > 1e-9 else 1.0
    div_benefit_pct = ((weighted_avg_vol - port_vol) / weighted_avg_vol * 100.0) if weighted_avg_vol > 1e-9 else 0.0

    risk_contributions = []
    for i, t in enumerate(tickers):
        mcr = (sigma_w[i] / port_vol) if port_vol > 1e-9 else 0.0
        ccr = w_vec[i] * mcr
        prc = (ccr / port_vol * 100.0) if port_vol > 1e-9 else (100.0 if len(tickers) == 1 else 0.0)
        risk_contributions.append({
            "ticker": t,
            "weightPct": round(w_vec[i] * 100.0, 2),
            "standaloneVolPct": round(standalone_vols[i] * 100.0, 2),
            "marginalRiskPct": round(mcr * 100.0, 2),
            "componentRiskPct": round(ccr * 100.0, 2),
            "riskContributionPct": round(prc, 2),
        })
    risk_contributions.sort(key=lambda x: x["riskContributionPct"], reverse=True)

    pairwise_corrs: List[float] = []
    high_pairs: List[dict] = []
    for i in range(len(tickers)):
        for j in range(i + 1, len(tickers)):
            c_val = corr_mat[i][j]
            pairwise_corrs.append(c_val)
            if abs(c_val) >= 0.70:
                high_pairs.append({
                    "pair": f"{tickers[i]} / {tickers[j]}",
                    "correlation": round(c_val, 3),
                })
    high_pairs.sort(key=lambda x: abs(x["correlation"]), reverse=True)
    avg_corr = (sum(pairwise_corrs) / len(pairwise_corrs)) if pairwise_corrs else None

    # Rolling correlations for top 3 pairs by combined weight
    pair_candidates = []
    for i in range(len(tickers)):
        for j in range(i + 1, len(tickers)):
            pair_candidates.append((w_vec[i] + w_vec[j], i, j))
    pair_candidates.sort(reverse=True)

    n_rets = len(ret_matrix[0])
    win = 60 if n_rets >= 90 else max(10, n_rets // 3)
    rolling_corrs = []
    if n_rets >= win:
        for _, i, j in pair_candidates[:4]:
            r_i = ret_matrix[i]
            r_j = ret_matrix[j]
            pts = []
            step = max(1, (n_rets - win) // 120)
            for idx in range(win, n_rets + 1, step):
                c_roll = correlation(r_i[idx - win : idx], r_j[idx - win : idx])
                pts.append({"date": dates[idx], "correlation": round(c_roll, 3)})
            if pts and pts[-1]["date"] != dates[-1]:
                pts.append({"date": dates[-1], "correlation": round(correlation(r_i[-win:], r_j[-win:]), 3)})
            rolling_corrs.append({
                "pair": f"{tickers[i]} vs {tickers[j]}",
                "series": pts,
            })

    # Sector concentration
    sector_map: Dict[str, float] = {}
    total_val = sum(float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0))) for h in holdings)
    for h in holdings:
        sec = h.get("sector", "Other")
        val = float(h.get("shares", 0)) * float(h.get("currentPrice", h.get("purchasePrice", 0)))
        sector_map[sec] = sector_map.get(sec, 0.0) + val
    sector_conc = [
        {
            "sector": sec,
            "weightPct": round((val / total_val * 100.0) if total_val > 0 else 0.0, 2),
        }
        for sec, val in sorted(sector_map.items(), key=lambda x: x[1], reverse=True)
    ]

    meta_out = dict(meta_in)
    meta_out["tradingDaysAligned"] = len(dates)
    meta_out["startDate"] = dates[0]
    meta_out["endDate"] = dates[-1]
    meta_out["missingObservationsHandled"] = missing_filled

    return {
        "tickers": tickers,
        "correlationMatrix": [[round(v, 3) for v in row] for row in corr_mat],
        "covarianceMatrixAnnualized": [[round(v, 6) for v in row] for row in cov_ann],
        "rollingCorrelations": rolling_corrs,
        "riskContributions": risk_contributions,
        "summary": {
            "portfolioVolatilityPct": round(port_vol * 100.0, 2),
            "weightedAvgVolatilityPct": round(weighted_avg_vol * 100.0, 2),
            "diversificationBenefitPct": round(div_benefit_pct, 2),
            "diversificationRatio": round(div_ratio, 3),
            "averagePairwiseCorrelation": round(avg_corr, 3) if avg_corr is not None else None,
            "highlyCorrelatedPairs": high_pairs,
            "sectorConcentration": sector_conc,
        },
        "education": (
            "Owning many positions does not automatically reduce portfolio risk if those holdings share high positive correlation "
            "(for example, multiple large-cap technology stocks moving together during macro selloffs). "
            "Diversification benefits arise when weighted average standalone volatility exceeds total portfolio volatility (Diversification Ratio > 1.0)."
        ),
        "meta": meta_out,
    }
