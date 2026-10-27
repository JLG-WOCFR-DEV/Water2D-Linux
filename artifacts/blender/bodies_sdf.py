"""Water2D floating objects: rubber duck, rounded oak cube, flat pebble, modelled in Blender and baked to signed
distance fields for the ray-traced viewer.

Run headless:
  Blender -b -P artifacts/blender/bodies_sdf.py -- src/next/render/core/bodies/assets [--n 48]

Unit space: the solver's sphere proxy has radius 1. Each shape has (about) the volume of that sphere, so what floats
on screen matches what floats in the simulation. Product axes, Y up: product (x, y, z) is Blender (x, -z, y).

Output `bodies.sdf`, little endian:
  'SDF2', u32 n, u32 count, f32 extent, u32 samples   (grid of n^3 cell centres over [-extent, extent]^3 per shape)
  count * n^3 float16 signed distances (radius units, negative inside), x fastest, then product y, then product z
  count * n^3 uint8 material ids (nearest part): 0 duck yellow, 1 beak orange, 2 eye black, 3 oak, 4 stone
  zero padding to a multiple of 4 bytes
  count * samples * 8 float32 outer-surface samples: position xyz, area, outward normal xyz, 0 (product axes, unit radius)
  count * 9 float32 inertia per unit mass about the centroid, row major (unit radius, uniform density)
The solver integrates pressure and torque over the samples and rotates the body with the inertia (S2).
Shapes: 0 duck, 1 oak cube, 2 pebble. Sources are saved next to the output as bodies.blend.
Shape 3, the metal cylinder (M4), is exact and appended by scripts/bake-cylinder-shape.mjs: run it after a re-bake.
"""
import math
import os
import struct
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_dir = os.path.abspath(argv[0] if argv else "src/next/render/core/bodies/assets")
n = int(argv[argv.index("--n") + 1]) if "--n" in argv else 48
extent = 1.7
UNIT_SPHERE_VOLUME = 4 / 3 * math.pi
os.makedirs(out_dir, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


def ellipsoid(name, location, radii, rotation=(0, 0, 0), subdivisions=5):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=1, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name, obj.scale = name, radii
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


# Duck facing Blender +X (product +X): body, raised tail, head, beak, two eyes. Each part is closed; the field is the
# minimum over parts, so overlaps need no boolean.
duck = [
    (ellipsoid("duck body", (-0.05, 0, -0.18), (1.0, 0.78, 0.6)), 0),
    (ellipsoid("duck tail", (-0.85, 0, 0.05), (0.32, 0.36, 0.3), rotation=(0, math.radians(-35), 0)), 0),
    (ellipsoid("duck head", (0.52, 0, 0.52), (0.45, 0.42, 0.44)), 0),
    (ellipsoid("duck beak", (0.98, 0, 0.42), (0.3, 0.2, 0.08)), 1),
    (ellipsoid("duck eye L", (0.86, 0.2, 0.66), (0.075, 0.075, 0.075), subdivisions=3), 2),
    (ellipsoid("duck eye R", (0.86, -0.2, 0.66), (0.075, 0.075, 0.075), subdivisions=3), 2),
]
# Oak cube of half-size 0.8 (volume 4.10 vs 4.19 for the unit sphere), edges bevelled 0.12.
bpy.ops.mesh.primitive_cube_add(size=1.6, location=(0, 0, 0))
cube = bpy.context.active_object
cube.name = "oak cube"
bevel = cube.modifiers.new("bevel", "BEVEL")
bevel.width, bevel.segments = 0.12, 6
bpy.ops.object.modifier_apply(modifier="bevel")
# Pebble: flattened, slightly irregular ellipsoid (1.32 x 1.02 x 0.72 radii, about the sphere volume).
pebble = ellipsoid("pebble", (0, 0, 0), (1.32, 1.02, 0.72), subdivisions=5)
texture = bpy.data.textures.new("pebble lumps", type="CLOUDS")
texture.noise_scale = 0.9
displace = pebble.modifiers.new("lumps", "DISPLACE")
displace.texture, displace.strength, displace.mid_level = texture, 0.08, 0.5
bpy.ops.object.select_all(action="DESELECT")
pebble.select_set(True)
bpy.context.view_layer.objects.active = pebble
bpy.ops.object.modifier_apply(modifier="lumps")
shapes = [duck, [(cube, 3)], [(pebble, 4)]]


def bake(parts):
    """Signed distance (min over closed parts) and nearest-part material at the n^3 cell centres, product order."""
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    trees = [(BVHTree.FromObject(obj, depsgraph), material) for obj, material in parts]  # mesh space = world space here
    field, ids = [], []
    for k in range(n):          # product z
        for j in range(n):      # product y
            for i in range(n):  # product x
                q = [-extent + (c + 0.5) * 2 * extent / n for c in (i, j, k)]
                point = Vector((q[0], -q[2], q[1]))
                best, best_material = 1e9, 0
                for tree, material in trees:
                    location, normal, _, distance = tree.find_nearest(point)
                    if location is None:
                        continue
                    signed = distance if (point - location).dot(normal) >= 0 else -distance
                    if signed < best:
                        best, best_material = signed, material
                field.append(best)
                ids.append(best_material)
    return field, ids


def volume_and_centroid(field):
    cell = 2 * extent / n
    inside, centre = 0, Vector((0, 0, 0))
    for index, value in enumerate(field):
        if value < 0:
            i, j, k = index % n, (index // n) % n, index // (n * n)
            inside += 1
            centre += Vector([-extent + (c + 0.5) * cell for c in (i, j, k)])
    return inside * cell ** 3, centre / max(inside, 1)


def mesh_volume(obj):
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    try:
        return mesh.calc_volume(signed=False)
    finally:
        mesh.free()


def fit_to_sphere(parts):
    """Uniform scale to the unit sphere's volume, then move the volume centroid (product coordinates) to the origin."""
    for _ in range(4):  # fixed point: the grid volume of thin bevels is not exactly linear in the scale
        # One closed mesh: exact volume. Overlapping parts (the duck): grid count, smooth enough for curved parts;
        # a grid count steps by whole cell layers on axis-aligned faces.
        field = bake_applied(parts)[0]
        volume = mesh_volume(parts[0][0]) if len(parts) == 1 else volume_and_centroid(field)[0]
        if abs(volume / UNIT_SPHERE_VOLUME - 1) < 0.01:
            break
        factor = (UNIT_SPHERE_VOLUME / volume) ** (1 / 3)
        for obj, _ in parts:
            obj.scale = (factor,) * 3
            obj.location = obj.location * factor
    _, centroid = volume_and_centroid(bake_applied(parts)[0])
    shift = Vector((centroid.x, -centroid.z, centroid.y))  # product to Blender
    for obj, _ in parts:
        obj.location -= shift
    bake_applied(parts)


def bake_applied(parts):
    bpy.ops.object.select_all(action="DESELECT")
    for obj, _ in parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = parts[0][0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return bake(parts)


for parts in shapes:
    fit_to_sphere(parts)
distances, materials = [], []
for index, parts in enumerate(shapes):
    field, ids = bake(parts)
    volume, centroid = volume_and_centroid(field)
    if len(parts) == 1:
        volume = mesh_volume(parts[0][0])
    print(f"shape {index}: volume {volume:.3f} (sphere {UNIT_SPHERE_VOLUME:.3f}), centroid {tuple(round(c, 3) for c in centroid)}")
    distances += field
    materials += ids
SAMPLES = 256


def blender_to_product(v):
    return (v.x, v.z, -v.y)


def surface_samples(parts):
    """Area-weighted points of the union's outer surface: candidates inside another part are dropped."""
    import random
    rng = random.Random(7)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    trees = [BVHTree.FromObject(obj, depsgraph) for obj, _ in parts]
    triangles = []
    for obj, _ in parts:
        mesh = obj.evaluated_get(depsgraph).to_mesh()
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            a, b, c = (mesh.vertices[i].co.copy() for i in tri.vertices)
            triangles.append((a, b, c, tri.normal.copy(), tri.area))
        obj.evaluated_get(depsgraph).to_mesh_clear()
    total = sum(t[4] for t in triangles)
    cumulative, running = [], 0.0
    for t in triangles:
        running += t[4]
        cumulative.append(running)
    import bisect
    kept, tried = [], 0
    while len(kept) < 8 * SAMPLES and tried < 200000:
        tried += 1
        a, b, c, normal, _ = triangles[bisect.bisect_left(cumulative, rng.random() * total)]
        u, v = rng.random(), rng.random()
        if u + v > 1:
            u, v = 1 - u, 1 - v
        point = a + (b - a) * u + (c - a) * v
        outer = True
        for tree in trees:
            location, n2, _, distance = tree.find_nearest(point)
            if location is not None and distance > 1e-4 and (point - location).dot(n2) < 0:
                outer = False
                break
        if outer:
            kept.append((point, normal))
    outer_area = total * len(kept) / tried
    chosen = kept[::max(1, len(kept) // SAMPLES)][:SAMPLES]
    return [(blender_to_product(p), outer_area / len(chosen), blender_to_product(n)) for p, n in chosen]


def inertia_per_mass(field):
    """(1/V) integral of (|x|^2 I - x x^T) over the inside cells, about the origin (the centroid), product axes."""
    cell = 2 * extent / n
    tensor = [[0.0] * 3 for _ in range(3)]
    count = 0
    for index, value in enumerate(field):
        if value >= 0:
            continue
        i, j, k = index % n, (index // n) % n, index // (n * n)
        x = [-extent + (c + 0.5) * cell for c in (i, j, k)]
        r2 = sum(v * v for v in x)
        for a in range(3):
            for b in range(3):
                tensor[a][b] += (r2 if a == b else 0.0) - x[a] * x[b]
        count += 1
    return [tensor[a][b] / count for a in range(3) for b in range(3)]


def exact_for_linear_pressure(samples, volume):
    """Smallest relative change of the sample areas that makes the quadrature exact for any linear pressure field:
    sum(n A) = 0 and sum(x_a n_b A) = V delta_ab (divergence theorem). Random samples miss both by a few percent, which
    turns the depth pressure into a spurious force on a submerged shape."""
    import numpy as np
    pos = np.array([s[0] for s in samples]); area = np.array([s[1] for s in samples]); nrm = np.array([s[2] for s in samples])
    rows = [nrm[:, b] * area for b in range(3)] + [pos[:, a] * nrm[:, b] * area for a in range(3) for b in range(3)]
    contributions = np.array(rows)
    target = np.array([0.0, 0.0, 0.0] + [volume if a == b else 0.0 for a in range(3) for b in range(3)])
    delta = contributions.T @ np.linalg.lstsq(contributions @ contributions.T, target - contributions.sum(axis=1), rcond=None)[0]
    delta = np.clip(delta, -0.8, 4.0)
    return [(s[0], float(s[1] * (1 + d)), s[2]) for s, d in zip(samples, delta)]


samples, inertia = [], []
for index, parts in enumerate(shapes):
    field_volume, _ = volume_and_centroid(distances[index * n ** 3:(index + 1) * n ** 3])
    shape_volume = mesh_volume(parts[0][0]) if len(parts) == 1 else field_volume
    shape_samples = exact_for_linear_pressure(surface_samples(parts), shape_volume)
    assert len(shape_samples) == SAMPLES, len(shape_samples)
    samples += shape_samples
    shape_inertia = inertia_per_mass(distances[index * n ** 3:(index + 1) * n ** 3])
    inertia += shape_inertia
    print(f"shape {index}: surface {sum(s[1] for s in shape_samples):.3f}, inertia diag {[round(shape_inertia[k], 3) for k in (0, 4, 8)]}")

for index, parts in enumerate(shapes):  # lay the three shapes side by side in the saved .blend only
    for obj, _ in parts:
        obj.location.y += 3.0 * index

with open(os.path.join(out_dir, "bodies.sdf"), "wb") as out:
    out.write(b"SDF2" + struct.pack("<IIfI", n, len(shapes), extent, SAMPLES))
    out.write(struct.pack(f"<{len(distances)}e", *distances))
    out.write(bytes(materials))
    out.write(bytes((-out.tell()) % 4))
    for position, area, normal in samples:
        out.write(struct.pack("<8f", *position, area, *normal, 0.0))
    out.write(struct.pack(f"<{len(inertia)}f", *inertia))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join("artifacts", "blender", "bodies.blend")))
print("baked", len(shapes), "shapes at", n, "per axis")
