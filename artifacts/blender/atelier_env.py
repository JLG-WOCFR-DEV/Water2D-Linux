"""Water2D atelier environment, generated from scratch in Blender (no external asset).

Outputs, in the directory given after `--`:
  atelier.hdr       equirectangular radiance seen from the tank centre (Radiance RGBE)
  table_albedo.jpg  top view of the oak table top albedo (sRGB), 1.6 m x 0.9 m

Run headless:
  Blender -b -P artifacts/blender/atelier_env.py -- src/next/render/core/environment/assets [--width 2048] [--samples 256] [--probe]

Coordinates: Blender Z up. The tank centre sits at the origin, the table top at z = 0 (the product's y = 0 floor of the
tank is 8 mm of glass above it, negligible at room scale). The web viewer maps product direction (x, y, z) to Blender
(x, -z, y); the camera below looks along Blender +Y with Z up so that the panorama centre is product -Z.
With --probe, coloured markers are added at +X (red), +Y (green) and +Z (blue) to check that mapping.
"""
import math
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_dir = os.path.abspath(argv[0] if argv else "src/next/render/core/environment/assets")
opt = lambda name, default: argv[argv.index(name) + 1] if name in argv else default
width = int(opt("--width", "2048"))
samples = int(opt("--samples", "256"))
probe = "--probe" in argv
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = True
    scene.cycles.device = "GPU"
except Exception:  # CPU fallback keeps the script portable
    scene.cycles.device = "CPU"
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.view_settings.view_transform = "Standard"
scene.world = bpy.data.worlds.new("outside")
scene.world.use_nodes = True
background = scene.world.node_tree.nodes["Background"]
background.inputs["Color"].default_value = (0.55, 0.7, 0.95, 1)  # sky seen through the window
background.inputs["Strength"].default_value = 1.2


def material(name, colour, roughness=0.6, emission=None, strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = roughness
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def wood(name, dark, light, scale):
    """Procedural plank grain: stretched noise and waves mixed between two oak tones."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.45
    coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (scale * 0.15, scale, scale)
    wave = nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = 2.0
    wave.inputs["Distortion"].default_value = 6.0
    wave.inputs["Detail"].default_value = 4.0
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 8.0
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (*dark, 1)
    mix.inputs[7].default_value = (*light, 1)
    blend = nodes.new("ShaderNodeMath")
    blend.operation = "MULTIPLY_ADD"
    blend.inputs[1].default_value = 0.6
    links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    links.new(wave.outputs["Fac"], blend.inputs[0])
    links.new(noise.outputs["Fac"], blend.inputs[2])
    links.new(blend.outputs["Value"], mix.inputs["Factor"])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    return mat


def box(name, location, size, mat):
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0] / 2, size[1] / 2, size[2] / 2)
    obj.data.materials.append(mat)
    return obj


plaster = material("plaster", (0.78, 0.76, 0.72), 0.9)
ceiling_white = material("ceiling", (0.85, 0.85, 0.84), 0.95)
floor_wood = wood("floor oak", (0.18, 0.10, 0.05), (0.42, 0.27, 0.15), 1.2)
shelf_wood = wood("shelf pine", (0.35, 0.22, 0.12), (0.62, 0.45, 0.28), 3.0)
metal = material("lamp metal", (0.05, 0.05, 0.05), 0.35)
books = [material(f"book {i}", c, 0.7) for i, c in enumerate([(0.55, 0.08, 0.06), (0.08, 0.22, 0.45), (0.85, 0.65, 0.2),
                                                              (0.12, 0.35, 0.18), (0.8, 0.78, 0.72)])]
plant = material("leaves", (0.08, 0.3, 0.07), 0.6)
pot = material("terracotta", (0.55, 0.25, 0.13), 0.8)

# Room: 7 m x 6 m, floor 0.9 m below the table top, ceiling 2.1 m above it. The window wall is +Y (product -Z), the wall
# the default camera faces, so the window shows in the water's reflections.
floor_z, ceil_z, hx, hy = -0.9, 2.1, 3.5, 3.0
box("floor", (0, 0, floor_z - 0.05), (2 * hx, 2 * hy, 0.1), floor_wood)
box("ceiling", (0, 0, ceil_z + 0.05), (2 * hx, 2 * hy, 0.1), ceiling_white)
box("wall -X", (-hx - 0.05, 0, 0.6), (0.1, 2 * hy, 3.2), plaster)
box("wall +X", (hx + 0.05, 0, 0.6), (0.1, 2 * hy, 3.2), plaster)
box("wall -Y", (0, -hy - 0.05, 0.6), (2 * hx, 0.1, 3.2), plaster)
# Window wall +Y: a 2.4 m x 1.5 m opening, sill 0.1 m above the table top.
win_lo, win_hi, win_half = 0.1, 1.6, 1.2
box("wall +Y low", (0, hy + 0.05, (floor_z + win_lo) / 2), (2 * hx, 0.1, win_lo - floor_z), plaster)
box("wall +Y high", (0, hy + 0.05, (win_hi + ceil_z) / 2), (2 * hx, 0.1, ceil_z - win_hi), plaster)
box("wall +Y left", (-(hx + win_half) / 2, hy + 0.05, (win_lo + win_hi) / 2), (hx - win_half, 0.1, win_hi - win_lo), plaster)
box("wall +Y right", ((hx + win_half) / 2, hy + 0.05, (win_lo + win_hi) / 2), (hx - win_half, 0.1, win_hi - win_lo), plaster)
for x in (-0.4, 0.4):
    box(f"mullion {x}", (x, hy + 0.05, (win_lo + win_hi) / 2), (0.05, 0.06, win_hi - win_lo), plaster)
# Late-morning sun through the window (falling on the floor between window and table), and a soft daylight emitter.
bpy.ops.object.light_add(type="SUN", location=(0, 6, 4))
sun = bpy.context.active_object
sun.data.energy = 4.0
sun.data.angle = math.radians(1.0)
sun.rotation_euler = (math.radians(-50), 0, math.radians(20))
bpy.ops.object.light_add(type="AREA", location=(0, hy + 0.6, (win_lo + win_hi) / 2))
sky_fill = bpy.context.active_object
sky_fill.data.shape = "RECTANGLE"
sky_fill.data.size, sky_fill.data.size_y = 2 * win_half, win_hi - win_lo
sky_fill.data.energy = 900
sky_fill.data.color = (0.8, 0.88, 1.0)
sky_fill.rotation_euler = (math.radians(90), 0, 0)
# Shelves with books on the -X wall, a pendant lamp, a plant by the window.
for k, z in enumerate((0.0, 0.55, 1.1)):
    box(f"shelf {k}", (-hx + 0.18, -1.0, z), (0.32, 2.2, 0.03), shelf_wood)
    y = -2.0
    for b in range(14):
        w = 0.035 + 0.02 * ((b * 7 + k) % 3)
        h = 0.2 + 0.05 * ((b * 5 + k) % 4)
        box(f"book {k}.{b}", (-hx + 0.2, y + w / 2, z + 0.015 + h / 2), (0.22, w, h), books[(b + k) % len(books)])
        y += w + 0.008
box("pendant", (0, 0, 1.55), (0.36, 0.36, 0.16), metal)
bpy.ops.object.light_add(type="POINT", location=(0, 0, 1.42))
bpy.context.active_object.data.energy = 60
bpy.context.active_object.data.color = (1.0, 0.85, 0.65)
box("pot", (1.9, 2.6, floor_z + 0.2), (0.35, 0.35, 0.4), pot)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.45, location=(1.9, 2.6, floor_z + 0.75))
bpy.context.active_object.data.materials.append(plant)
if probe:
    for name, location, colour in (("probe +X", (3.0, 0, 0), (1, 0, 0)), ("probe +Y", (0, 2.5, 0), (0, 1, 0)), ("probe +Z", (0, 0, 1.9), (0, 0, 1))):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.25, location=location)
        bpy.context.active_object.data.materials.append(material(name, (0, 0, 0), 1.0, colour, 40.0))

# Panorama from the tank centre (the table itself is drawn analytically by the viewer, so it is not in this render).
bpy.ops.object.camera_add(location=(0, 0, 0.15), rotation=(math.radians(90), 0, 0))
camera = bpy.context.active_object
camera.data.type = "PANO"
camera.data.panorama_type = "EQUIRECTANGULAR"
scene.camera = camera
scene.render.resolution_x, scene.render.resolution_y = width, width // 2
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "HDR"
scene.render.filepath = os.path.join(out_dir, "atelier_probe.hdr" if probe else "atelier.hdr")
bpy.ops.render.render(write_still=True)
if probe:
    sys.exit(0)

# Table-top albedo, baked flat: an emission-only copy of the oak, seen orthographically from above.
for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
oak = wood("table oak", (0.30, 0.17, 0.08), (0.58, 0.39, 0.22), 2.2)
tree = oak.node_tree
bsdf = tree.nodes["Principled BSDF"]
emit = tree.nodes.new("ShaderNodeEmission")
tree.links.new(bsdf.inputs["Base Color"].links[0].from_socket, emit.inputs["Color"])
tree.links.new(emit.outputs["Emission"], tree.nodes["Material Output"].inputs["Surface"])
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0))
top = bpy.context.active_object
top.scale = (1.6, 0.9, 1)
top.data.materials.append(oak)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0
bpy.ops.object.camera_add(location=(0, 0, 2), rotation=(0, 0, 0))
ortho = bpy.context.active_object
ortho.data.type = "ORTHO"
ortho.data.ortho_scale = 1.6
scene.camera = ortho
scene.render.resolution_x, scene.render.resolution_y = 1600, 900
scene.cycles.samples = 16
scene.view_settings.view_transform = "Standard"
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 88
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = os.path.join(out_dir, "table_albedo.jpg")
bpy.ops.render.render(write_still=True)
