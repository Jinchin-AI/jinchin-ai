"""Үр дүнгийн хүснэгт ба график."""
import matplotlib

matplotlib.use("Agg")    # цонх нээхгүй, зөвхөн файлд зурна
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

COLS = ["n", "Top-1", "Top-3", "Top-10", "Recall@15", "2-digit", "4-digit"]
INK, MUTED, GRID = "#191919", "#666666", "#eeeeee"
C_TOP1, C_R15, LINE = "#1f5fae", "#8fbbea", "#cfcfcf"


def results_table(results, methods, sets):
    """{(арга, тест): оноо} -> хувиар бичсэн хүснэгт, арга x тестийн багцаар эрэмбэлсэн."""
    res = pd.DataFrame(results).T[COLS]
    res.index.names = ["Method", "Test set"]
    res["n"] = res["n"].astype(int)
    for c in COLS[1:]:
        res[c] = (res[c].astype(float) * 100).round(1)
    return res.reindex(pd.MultiIndex.from_product([methods, sets], names=res.index.names))


def plot_comparison(res, methods, panels, path):
    """Арга бүрийн Top-1 (эхний таамаг) ба Recall@15 (зөв код эхний 15-д), тестийн багц бүрт нэг самбар."""
    fig, axes = plt.subplots(1, len(panels), figsize=(5 * len(panels), 4.6), sharey=True)
    for ax, ev in zip(np.atleast_1d(axes), panels):
        ys = np.arange(len(methods))[::-1]
        for y, m in zip(ys, methods):
            a, b = res.loc[(m, ev), "Top-1"], res.loc[(m, ev), "Recall@15"]
            ax.plot([a, b], [y, y], color=LINE, lw=2, zorder=1)
            ax.scatter([a], [y], s=80, color=C_TOP1, edgecolor="white", linewidth=1.5, zorder=3,
                       label="Top-1" if y == ys[0] else None)
            ax.scatter([b], [y], s=80, color=C_R15, edgecolor="white", linewidth=1.5, zorder=3,
                       label="Recall@15" if y == ys[0] else None)
            ax.text(a - 2.5, y, f"{a:.0f}%", ha="right", va="center", fontsize=9, color=INK)
            ax.text(b + 2.5, y, f"{b:.0f}%", ha="left", va="center", fontsize=9, color=MUTED)
        ax.set_yticks(ys, methods)
        ax.set_xlim(-14, 114)
        ax.set_xticks([0, 25, 50, 75, 100])
        ax.xaxis.set_major_formatter(lambda v, _: f"{v:.0f}%")
        ax.set_title(f"{ev} (n = {int(res.loc[(methods[0], ev), 'n'])})", loc="left", fontsize=11, color=INK)
        ax.grid(axis="x", color=GRID)
        ax.set_axisbelow(True)
        ax.tick_params(axis="y", length=0)
        for s in ["top", "right", "left"]:
            ax.spines[s].set_visible(False)
    np.atleast_1d(axes)[0].legend(loc="lower right", frameon=False, fontsize=9)
    fig.suptitle("All methods: first guess (Top-1) vs. correct code in the top 15 (Recall@15)",
                 x=0.01, ha="left", fontsize=12, color=INK)
    fig.tight_layout()
    fig.savefig(path, dpi=200, bbox_inches="tight")
    plt.close(fig)


def plot_loss(log_history, path):
    """Сургалтын loss: буурч байвал загвар зөв кодыг бусдаас ялгаж сурч байна."""
    hist = pd.DataFrame(log_history)
    if "loss" not in hist:
        return
    loss = hist.dropna(subset=["loss"])
    fig, ax = plt.subplots(figsize=(7.5, 3))
    ax.plot(loss["step"], loss["loss"], color=C_TOP1, lw=2)
    ax.set_xlabel("training step", color=MUTED)
    ax.set_title("Fine-tuning loss (MultipleNegativesRankingLoss)", loc="left", fontsize=11, color=INK)
    ax.grid(axis="y", color=GRID)
    ax.set_axisbelow(True)
    for s in ["top", "right"]:
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(path, dpi=200, bbox_inches="tight")
    plt.close(fig)


def val_history(log_history):
    """Epoch бүрийн val Top-1/3/10/15 (InformationRetrievalEvaluator-ийн accuracy@k)."""
    hist = pd.DataFrame(log_history)
    cols = [c for c in hist.columns if c.startswith("eval_") and c.endswith(
        ("accuracy@1", "accuracy@3", "accuracy@10", "accuracy@15"))]
    return hist.dropna(subset=[cols[0]])[["epoch"] + cols].round(3) if cols else pd.DataFrame()
