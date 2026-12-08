"""합성 인체적용시험 원자료와 통계. 실제 시험 데이터가 아니다."""
import numpy as np
from scipy import stats

ALL_TIMES = ["도포 전", "도포 30분 후", "24시간 후", "48시간 후", "72시간 후", "96시간 후", "120시간 후"]


def fmt_p(p):
    return "<0.001" if p < 0.001 else f"{p:.3f}"


def _build(seed, n, test_delta, test_sd, ctrl_delta):
    rng = np.random.default_rng(seed)
    base = np.clip(rng.normal(32.0, 4.3, n), 22, 44)
    resp = np.clip(rng.normal(1.0, 0.18, n), 0.55, 1.5)
    test = [base] + [base + m * resp + rng.normal(0, sd * 0.55, n) for m, sd in zip(test_delta, test_sd)]
    cbase = base + rng.normal(0, 1.2, n)
    ctrl = [cbase] + [cbase + m + rng.normal(0, 1.8, n) for m in ctrl_delta]
    ages = rng.integers(20, 60, n)
    return np.round(np.array(test).T, 1), np.round(np.array(ctrl).T, 1), ages


def generate(profile, seed_start=20260926):
    """profile: 'normal' (모든 시점 유의) 또는 'fade' (96시간까지 유의, 120시간 비유의)."""
    n = 30
    if profile == "normal":
        td, ts = [26.3, 15.0, 11.4, 8.0, 5.7, 3.9], [6.0, 5.0, 4.5, 4.0, 3.6, 3.2]
    elif profile == "fade":
        td, ts = [26.3, 14.0, 9.5, 5.5, 2.6, 0.4], [6.0, 5.0, 4.5, 4.0, 3.6, 3.4]
    else:
        raise ValueError(profile)
    cd = [0.6, 0.3, 0.2, -0.1, 0.1, -0.2]
    for seed in range(seed_start, seed_start + 2000):
        test, ctrl, ages = _build(seed, n, td, ts, cd)
        if test[:, 0].max() >= 45 or ctrl[:, 0].max() >= 45:
            continue
        tp = [stats.wilcoxon(test[:, k], test[:, 0]).pvalue for k in range(1, 7)]
        cp = [stats.wilcoxon(ctrl[:, k], ctrl[:, 0]).pvalue for k in range(1, 7)]
        dp = [stats.wilcoxon(test[:, k] - test[:, 0], ctrl[:, k] - ctrl[:, 0]).pvalue for k in range(1, 7)]
        if any(p <= 0.05 for p in cp):
            continue
        if profile == "normal" and all(p < 0.05 for p in tp) and all(p < 0.05 for p in dp):
            break
        if profile == "fade" and all(p < 0.05 for p in tp[:5]) and tp[5] > 0.10 and all(p < 0.05 for p in dp[:5]):
            break
    else:
        raise RuntimeError("조건을 만족하는 seed 없음")

    def rows(arr, pv):
        b = arr[:, 0].mean()
        out = []
        for k, t in enumerate(ALL_TIMES):
            m, sd = arr[:, k].mean(), arr[:, k].std(ddof=1)
            out.append({"time": t, "mean": f"{m:.1f}", "sd": f"{sd:.1f}",
                        "change": None if k == 0 else f"{(m - b) / b * 100:+.1f}%",
                        "p": None if k == 0 else fmt_p(pv[k - 1]),
                        "p_value": None if k == 0 else float(pv[k - 1]),
                        "delta": None if k == 0 else f"{m - b:+.1f}"})
        return out

    return {
        "profile": profile, "seed": seed, "n": n,
        "age_mean": f"{ages.mean():.1f}", "age_sd": f"{ages.std(ddof=1):.1f}",
        "age_min": int(ages.min()), "age_max": int(ages.max()),
        "shapiro_p": fmt_p(stats.shapiro(test[:, 6] - test[:, 0]).pvalue),
        "test": rows(test, tp), "ctrl": rows(ctrl, cp),
        "diff_p": [fmt_p(p) for p in dp],
        "subjects": [{"id": f"S{i + 1:02d}", "age": int(ages[i]),
                      "test": [f"{v:.1f}" for v in test[i]], "ctrl": [f"{v:.1f}" for v in ctrl[i]]} for i in range(n)],
    }
