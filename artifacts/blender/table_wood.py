"""Water2D table top: PBR maps prepared from the Poly Haven scan "wood_table_001" (CC0, 1.5 m x 1.5 m, 2k JPG).

Inputs, in the directory given first after `--` (download, then check the MD5 sums given by
https://api.polyhaven.com/files/wood_table_001):
  wood_table_001_diff_2k.jpg    a36483628b915dabf82961ab2a62a85c
  wood_table_001_nor_gl_2k.jpg  50dbc9fe086df00f6bce819eae6091d1
  wood_table_001_arm_2k.jpg     b6bad8a52cc95a5b9cca64ab78c37da5

Outputs, in the directory given second, as uncompressed Targa:
  table_albedo.tga   sRGB albedo: the scan's grain (luminance) carried on the oak tone the scene was tuned with
                     (linear mean of the former procedural top), so exposure and mood are unchanged
  table_surface.tga  linear: R, G = OpenGL tangent normal x, y; B = perceptual roughness (the scan's ARM green)

Run headless, then encode (the albedo's chroma is constant, so 4:2:0 costs nothing; the surface map carries
independent data per channel and keeps every sample):
  Blender -b --factory-startup -P artifacts/blender/table_wood.py -- <downloads> <out>
  cjpeg -quality 86 -sample 2x2 -optimize -outfile table_albedo.jpg <out>/table_albedo.tga
  cjpeg -quality 88 -sample 1x1 -optimize -outfile table_surface.jpg <out>/table_surface.tga
"""
import os
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
source, out_dir = os.path.abspath(argv[0]), os.path.abspath(argv[1])
os.makedirs(out_dir, exist_ok=True)

OAK_LINEAR_MEAN = np.array([0.516, 0.335, 0.183], dtype=np.float32)  # former table_albedo.jpg, sRGB mean (0.745, 0.614, 0.465)
GRAIN_CONTRAST = 0.75  # exponent on the scan's luminance ratio: the dark wenge grain, softened for a light oak


def load(name):
    image = bpy.data.images.load(os.path.join(source, name))
    image.colorspace_settings.name = "Non-Color"  # raw bytes; sRGB is decoded below where it applies
    width, height = image.size
    return np.array(image.pixels[:], dtype=np.float32).reshape(height, width, 4)[:, :, :3]


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1.0 / 2.4) - 0.055)


def save(name, rgb):
    height, width, _ = rgb.shape
    image = bpy.data.images.new(name, width, height, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels[:] = np.dstack([np.clip(rgb, 0.0, 1.0), np.ones((height, width, 1), np.float32)]).ravel()
    image.filepath_raw = os.path.join(out_dir, name)
    image.file_format = "TARGA_RAW"
    image.save()


scan = to_linear(load("wood_table_001_diff_2k.jpg"))
luminance = scan @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
ratio = np.power(luminance / luminance.mean(), GRAIN_CONTRAST)
albedo = OAK_LINEAR_MEAN * (ratio / ratio.mean())[:, :, None]
save("table_albedo.tga", to_srgb(np.clip(albedo, 0.0, 0.9)))

normal = load("wood_table_001_nor_gl_2k.jpg")
arm = load("wood_table_001_arm_2k.jpg")
save("table_surface.tga", np.dstack([normal[:, :, 0], normal[:, :, 1], arm[:, :, 1]]))
print("table maps written to", out_dir)
