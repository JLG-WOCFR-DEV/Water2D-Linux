"""Compare audit screenshots offline; this does not execute a GPU regression test."""
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parent
CAPTURES = ROOT / "captures"
ROI = (280, 230, 970, 695)  # Scene, excluding controls and the coach message.


def compare(first, second):
    with Image.open(CAPTURES / first) as a, Image.open(CAPTURES / second) as b:
        aa = a.convert("RGB").crop(ROI)
        bb = b.convert("RGB").crop(ROI)
        diff = ImageChops.difference(aa, bb)
        changed = sum(pixel != (0, 0, 0) for pixel in diff.getdata())
        return {
            "first": first,
            "second": second,
            "roi": ROI,
            "identical": diff.getbbox() is None,
            "changed_pixels": changed,
            "mean_absolute_rgb_difference_255": sum(ImageStat.Stat(diff).mean) / 3,
        }


report = {
    "scope": "Offline pixel evidence; not a runtime regression test or performance qualification.",
    "paused_lamp_0_vs_3": compare("04-lamp-night-zero.png", "05-lamp-night-max-paused.png"),
    "paused_vs_resumed": compare("05-lamp-night-max-paused.png", "06-lamp-night-running.png"),
    "captures": [],
}
for path in sorted(CAPTURES.glob("*.png")):
    with Image.open(path) as im:
        im.verify()
    with Image.open(path) as im:
        size = im.size
    report["captures"].append({
        "file": path.name,
        "size": size,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
    })
(ROOT / "capture-evidence.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
print(json.dumps({k: v for k, v in report.items() if k != "captures"}, ensure_ascii=False, indent=2))
print(f"Verified {len(report['captures'])} PNG files.")
