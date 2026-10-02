"""Plot saved GPU measurements only; never executes a solver or edits an image."""

from pathlib import Path
import hashlib
import json
import platform
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

directory = Path(__file__).resolve().parent
gpu_path = directory / "gpu-result.json"
app_path = directory / "app-result.json"
gpu = json.loads(gpu_path.read_text())
app = json.loads(app_path.read_text())
if not gpu["ok"] or not app["ok"]:
    raise RuntimeError("Both recorded campaigns must be successful before plotting")

fig, axes = plt.subplots(2, 3, figsize=(14, 8), constrained_layout=True)
summary = {
    "scope": "Saved actual GPU data; D=0; no product ink appearance or performance claim",
    "gpuResultSHA256": hashlib.sha256(gpu_path.read_bytes()).hexdigest(),
    "appResultSHA256": hashlib.sha256(app_path.read_bytes()).hexdigest(),
    "plotRuntime": {"python": platform.python_version(), "matplotlib": matplotlib.__version__, "numpy": np.__version__},
    "campaigns": [],
}
for row, campaign in enumerate(gpu["campaigns"]):
    for column, pose in enumerate([campaign["initial"], campaign["poses"][-1]]):
        ax = axes[row, column]
        xy = np.asarray(pose["positions"])
        concentration = np.asarray(pose["concentrations"])
        clear = concentration == 0
        ax.scatter(xy[clear, 0], xy[clear, 1], c="#c4cbd1", s=1.5, linewidths=0)
        coloured = ax.scatter(
            xy[~clear, 0], xy[~clear, 1], c=concentration[~clear],
            cmap="magma", vmin=0, vmax=1, s=3, linewidths=0,
        )
        ax.set(xlim=(0, 3200), ylim=(1800, 0), aspect="equal")
        ax.set_title(f"{campaign['population']:,} initiaux — pas {0 if column == 0 else 600}\n"
                     f"{pose['liveCount']:,} porteurs vivants".replace(",", " "))
        ax.set_xlabel("x (unité de simulation)")
        ax.set_ylabel("y (unité de simulation)")
        ax.spines[["top", "right"]].set_visible(False)
    fig.colorbar(coloured, ax=axes[row, :2], label="concentration c ∈ [0, 1]", shrink=0.72)

    events = campaign["events"]
    times = np.arange(1, 601) * campaign["dt"]
    measured = np.asarray([event["QLive"] for event in events])
    emitted = np.cumsum([event["emittedQ"] for event in events], dtype=np.float64)
    removed = np.cumsum([event["removedQ"] for event in events], dtype=np.float64)
    expected = campaign["initial"]["QLive"] + emitted - removed
    errors = np.abs(measured - expected)
    scales = np.maximum(1, campaign["initial"]["QLive"] + emitted + removed)
    ax = axes[row, 2]
    ax.plot(times, expected, color="#153d64", linewidth=2.8, label="bilan indépendant")
    ax.plot(times, measured, color="#c45d32", linewidth=1.2, linestyle="--", label="Σ c GPU lus")
    ax.set(xlabel="temps simulé (s)", ylabel="Q = Σ c (fraction de référence)")
    ax.set_title(f"600 pas — {campaign['emittedCount']} naissances / {campaign['removedCount']} sorties")
    ax.grid(alpha=0.18)
    ax.legend(loc="best", frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    summary["campaigns"].append({
        "population": campaign["population"],
        "finalLiveCount": campaign["finalLiveCount"],
        "finalQLive": float(measured[-1]),
        "independentFinalQ": float(expected[-1]),
        "maximumAbsRawTransportBudgetError": float(errors.max()),
        "maximumScaledRawTransportBudgetError": float((errors / scales).max()),
        "journalFinalQ": campaign["ledger"]["initialQ"] + campaign["ledger"]["injectedQ"]
                         + campaign["ledger"]["emittedQ"] - campaign["ledger"]["removedQ"],
        "finalJournalBudgetError": abs(float(measured[-1]) - (campaign["ledger"]["initialQ"]
            + campaign["ledger"]["injectedQ"] + campaign["ledger"]["emittedQ"] - campaign["ledger"]["removedQ"])),
        "budget": "1e-6 * max(1, initialQ + emittedQ + removedQ)",
    })

fig.suptitle("M1 — concentration passive transportée par le vrai GPU (D = 0)\n"
             "Diagnostic des données sauvegardées ; ce n’est pas le rendu d’encre du produit", fontsize=15)
fig.savefig(directory / "concentration-diagnostic.png", dpi=180)
fig.savefig(directory / "concentration-diagnostic.svg")
svg_path = directory / "concentration-diagnostic.svg"
svg_path.write_text("\n".join(line.rstrip() for line in svg_path.read_text().splitlines()) + "\n")
plt.close(fig)
(directory / "analysis-summary.json").write_text(json.dumps(summary, indent=2) + "\n")
print(json.dumps(summary, ensure_ascii=False))
