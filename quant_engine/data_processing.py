"""Market data alignment, linear algebra, and statistical primitives (Python 3.11)."""

from __future__ import annotations

import math
from typing import Dict, List, Optional, Sequence, Tuple

TRADING_DAYS_PER_YEAR = 252


def norm_cdf(x: float) -> float:
    """Standard normal cumulative distribution function."""
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_pdf(x: float) -> float:
    """Standard normal probability density function."""
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def norm_ppf(p: float) -> float:
    """Inverse standard normal CDF (Acklam's rational approximation)."""
    if p <= 0.0:
        return -10.0
    if p >= 1.0:
        return 10.0
    if p == 0.5:
        return 0.0

    a = [
        -3.969683028665376e01,
        2.209460984245205e02,
        -2.759285104469687e02,
        1.383577518672690e02,
        -3.066479806614716e01,
        2.506628277459239e00,
    ]
    b = [
        -5.447609879822406e01,
        1.615858368580409e02,
        -1.556989798598866e02,
        6.680131188771972e01,
        -1.328068155288572e01,
    ]
    c = [
        -7.784894002430293e-03,
        -3.223964580411365e-01,
        -2.400758277161838e00,
        -2.549732539343734e00,
        4.374664141464968e00,
        2.938163982698783e00,
    ]
    d = [
        7.784695709041462e-03,
        3.224671290700398e-01,
        2.445134137142996e00,
        3.754408661907416e00,
    ]

    p_low = 0.02425
    p_high = 1.0 - p_low

    if p < p_low:
        q = math.sqrt(-2.0 * math.log(p))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / (
            (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0
        )
    if p <= p_high:
        q = p - 0.5
        r = q * q
        return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (
            ((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0
        )
    q = math.sqrt(-2.0 * math.log(1.0 - p))
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / (
        (((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0
    )


def mean(vals: Sequence[float]) -> float:
    return sum(vals) / len(vals) if vals else 0.0


def sample_variance(vals: Sequence[float]) -> float:
    n = len(vals)
    if n < 2:
        return 0.0
    m = sum(vals) / n
    return sum((x - m) ** 2 for x in vals) / (n - 1)


def sample_std(vals: Sequence[float]) -> float:
    return math.sqrt(max(0.0, sample_variance(vals)))


def covariance(x: Sequence[float], y: Sequence[float]) -> float:
    n = min(len(x), len(y))
    if n < 2:
        return 0.0
    mx = sum(x[:n]) / n
    my = sum(y[:n]) / n
    return sum((x[i] - mx) * (y[i] - my) for i in range(n)) / (n - 1)


def correlation(x: Sequence[float], y: Sequence[float]) -> float:
    sx = sample_std(x)
    sy = sample_std(y)
    if sx <= 1e-12 or sy <= 1e-12:
        return 0.0
    cov = covariance(x, y)
    return max(-1.0, min(1.0, cov / (sx * sy)))


def quantile(sorted_vals: Sequence[float], q: float) -> float:
    """Linearly interpolated empirical quantile for sorted sequence."""
    n = len(sorted_vals)
    if n == 0:
        return 0.0
    if n == 1:
        return float(sorted_vals[0])
    pos = max(0.0, min(float(n - 1), q * (n - 1)))
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return float(sorted_vals[lo])
    frac = pos - lo
    return float(sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac)


def align_price_series(
    series_map: Dict[str, List[dict]],
    tickers: Sequence[str],
    use_adj_close: bool = True,
) -> Tuple[List[str], Dict[str, List[float]], int]:
    """
    Align multiple ticker bar series on common trading dates.
    Deduplicates by date, handles small missing gaps via forward-fill within
    the common active overlap window, and returns sorted dates + aligned price vectors.
    """
    clean_maps: Dict[str, Dict[str, float]] = {}
    first_dates: List[str] = []
    last_dates: List[str] = []
    all_dates_set = set()

    for t in tickers:
        bars = series_map.get(t, [])
        dmap: Dict[str, float] = {}
        for b in bars:
            d = b.get("date")
            p = b.get("adjClose") if use_adj_close and b.get("adjClose") else b.get("close")
            if d and isinstance(p, (int, float)) and not math.isnan(p) and p > 0:
                dmap[d] = float(p)
        if dmap:
            clean_maps[t] = dmap
            s_dates = sorted(dmap.keys())
            first_dates.append(s_dates[0])
            last_dates.append(s_dates[-1])
            all_dates_set.update(s_dates)

    if not clean_maps or len(clean_maps) < len([t for t in tickers if t in clean_maps]):
        return [], {}, 0

    active_tickers = [t for t in tickers if t in clean_maps]
    if not active_tickers:
        return [], {}, 0

    # Use intersection start/end window across all available tickers, and forward-fill missing observations
    common_start = max(first_dates)
    common_end = min(last_dates)
    candidate_dates = sorted(d for d in all_dates_set if common_start <= d <= common_end)

    if len(candidate_dates) < 2:
        return [], {}, 0

    aligned: Dict[str, List[float]] = {t: [] for t in active_tickers}
    missing_filled = 0
    last_known: Dict[str, Optional[float]] = {t: None for t in active_tickers}
    final_dates: List[str] = []

    for d in candidate_dates:
        row_ok = True
        row_vals: Dict[str, float] = {}
        row_missing = 0
        for t in active_tickers:
            val = clean_maps[t].get(d)
            if val is not None:
                last_known[t] = val
                row_vals[t] = val
            elif last_known[t] is not None:
                row_vals[t] = float(last_known[t])
                row_missing += 1
            else:
                row_ok = False
                break
        if row_ok:
            final_dates.append(d)
            missing_filled += row_missing
            for t in active_tickers:
                aligned[t].append(row_vals[t])

    return final_dates, aligned, missing_filled


def compute_simple_returns(prices: Sequence[float]) -> List[float]:
    if len(prices) < 2:
        return []
    rets: List[float] = []
    for i in range(1, len(prices)):
        prev = prices[i - 1]
        curr = prices[i]
        rets.append((curr / prev) - 1.0 if prev > 0 else 0.0)
    return rets


def compute_covariance_matrix(return_vectors: Sequence[Sequence[float]], annualize: bool = True) -> List[List[float]]:
    n = len(return_vectors)
    if n == 0:
        return []
    scale = TRADING_DAYS_PER_YEAR if annualize else 1.0
    mat = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i, n):
            c = covariance(return_vectors[i], return_vectors[j]) * scale
            mat[i][j] = c
            mat[j][i] = c
    return mat


def compute_correlation_matrix(return_vectors: Sequence[Sequence[float]]) -> List[List[float]]:
    n = len(return_vectors)
    if n == 0:
        return []
    mat = [[0.0] * n for _ in range(n)]
    for i in range(n):
        mat[i][i] = 1.0
        for j in range(i + 1, n):
            r = correlation(return_vectors[i], return_vectors[j])
            mat[i][j] = r
            mat[j][i] = r
    return mat


def mat_vec(mat: Sequence[Sequence[float]], vec: Sequence[float]) -> List[float]:
    return [sum(row[j] * vec[j] for j in range(len(vec))) for row in mat]


def quad_form(vec: Sequence[float], mat: Sequence[Sequence[float]]) -> float:
    mv = mat_vec(mat, vec)
    return sum(vec[i] * mv[i] for i in range(len(vec)))


def cholesky_decomposition(matrix: Sequence[Sequence[float]]) -> List[List[float]]:
    """
    Cholesky decomposition L such that L @ L.T == matrix.
    Applies minimal diagonal jitter if matrix is near-singular (semi-definite).
    """
    n = len(matrix)
    if n == 0:
        return []

    jitter = 0.0
    for attempt in range(8):
        L = [[0.0] * n for _ in range(n)]
        ok = True
        for i in range(n):
            for j in range(i + 1):
                s = sum(L[i][k] * L[j][k] for k in range(j))
                if i == j:
                    val = matrix[i][i] + jitter - s
                    if val <= 1e-14:
                        ok = False
                        break
                    L[i][j] = math.sqrt(val)
                else:
                    if abs(L[j][j]) < 1e-14:
                        ok = False
                        break
                    L[i][j] = (matrix[i][j] - s) / L[j][j]
            if not ok:
                break
        if ok:
            return L
        jitter = 1e-10 if jitter == 0.0 else jitter * 10.0

    # Fallback to diagonal standard deviations if severely degenerate
    return [
        [math.sqrt(max(1e-10, matrix[i][i])) if i == j else 0.0 for j in range(n)]
        for i in range(n)
    ]
