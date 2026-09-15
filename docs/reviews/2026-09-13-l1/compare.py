"""Compare fixed-camera screenshots; exclude menus and the lamp/selection marker."""
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).parent
ROI = (300, 540, 550, 680)

def compare(a, b):
    with Image.open(ROOT / a) as first, Image.open(ROOT / b) as second:
        diff = ImageChops.difference(first.convert('RGB').crop(ROI), second.convert('RGB').crop(ROI))
        return dict(first=a, second=b, roi=ROI,
                    changed_pixels=sum(p != (0, 0, 0) for p in diff.getdata()),
                    mean_rgb_difference=sum(ImageStat.Stat(diff).mean) / 3)

results = [compare('before-0.png', 'before-3.png'), compare('after-0.png', 'after-3.png'),
           compare('after-3.png', 'after-3-idle.png'), compare('after-midi.png', 'after-nuit.png')]
for name in ['ssfr', 'heightfield']:
    if (ROOT / f'{name}-0.png').exists(): results.append(compare(f'{name}-0.png', f'{name}-3.png'))
    if (ROOT / f'{name}-midi.png').exists(): results.append(compare(f'{name}-midi.png', f'{name}-nuit.png'))
(ROOT / 'pixel-evidence.json').write_text(json.dumps(results, indent=2) + '\n')
print(json.dumps(results, indent=2))
assert results[0]['changed_pixels'] == 0, 'before must reproduce the missing redraw'
assert results[1]['changed_pixels'] > 100, 'lamp must affect the basin, not just its marker'
assert results[2]['changed_pixels'] == 0, 'paused basin must settle back to an unchanged image'
assert results[3]['changed_pixels'] > 100, 'ambiance must update while paused'
