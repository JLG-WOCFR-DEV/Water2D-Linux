"""Create an editable, millimetre-dimensioned faucet and studio render in Blender.

Run: blender -b --factory-startup -noaudio --python create_robinet.py
Geometry is authored in millimetres and stored in metres. No external assets.
"""
import bpy
import json
import math
import os
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parent
MM = 0.001
TAU = 2 * math.pi

# This script runs in its own Blender process; it does not touch another session.
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for collection in list(bpy.data.collections):
    if collection.name != 'Collection':
        bpy.data.collections.remove(collection)
scene = bpy.context.scene
scene.name = 'ARC — Mitigeur chromé'
scene.unit_settings.system = 'METRIC'
scene.unit_settings.length_unit = 'MILLIMETERS'
product = bpy.data.collections.new('ROBINET | Pièces modifiables')
scene.collection.children.link(product)
studio = bpy.data.collections.new('STUDIO | Caméra et éclairage')
scene.collection.children.link(studio)


def material(name, color, metallic=0, roughness=0.3):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    return mat


chrome = material('Chrome poli | Corps', (0.64, 0.70, 0.76), 1, 0.16)
satin = material('Chrome satiné | Bagues', (0.48, 0.53, 0.58), 1, 0.24)
rubber = material('Élastomère | Joints', (0.009, 0.013, 0.017), 0, 0.43)
dark = material('Intérieur du mousseur', (0.021, 0.026, 0.029), 0.55, 0.32)
red = material('Repère eau chaude', (0.48, 0.018, 0.009), 0.2, 0.23)
blue = material('Repère eau froide', (0.006, 0.095, 0.36), 0.2, 0.23)
floor_mat = material('Fond | Pierre chaude', (0.26, 0.245, 0.22), 0, 0.38)


def link(obj, collection=product):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)
    return obj


def mesh_object(name, verts, faces, mat, smooth=True):
    mesh = bpy.data.meshes.new(name + ' | Maillage')
    mesh.from_pydata([tuple(MM * v for v in p) for p in verts], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    product.objects.link(obj)
    obj.data.materials.append(mat)
    for polygon in mesh.polygons:
        polygon.use_smooth = smooth
    return obj


def lathe(name, profile, mat, segments=96, origin=(0, 0, 0), axis='Z'):
    """Closed radial section, including hollow collars; profile order z/r CCW."""
    vertices = []
    for radius, z in profile:
        for i in range(segments):
            a = TAU * i / segments
            p = Vector((radius * math.cos(a), radius * math.sin(a), z))
            if axis == '-Y':
                p = Vector((p.x, -p.z, p.y))
            vertices.append(tuple(p + Vector(origin)))
    faces = []
    for j in range(len(profile)):
        nxt = (j + 1) % len(profile)
        for i in range(segments):
            k = (i + 1) % segments
            faces.append((j * segments + i, j * segments + k,
                          nxt * segments + k, nxt * segments + i))
    return mesh_object(name, vertices, faces, mat)


def cylinder(name, radius, depth, center, mat, direction=(0, 0, 1), bevel=0.5, vertices=80):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius * MM,
                                       depth=depth * MM, location=Vector(center) * MM)
    obj = link(bpy.context.object)
    obj.name = name
    obj.rotation_euler = Vector(direction).to_track_quat('Z', 'Y').to_euler()
    obj.data.materials.append(mat)
    for polygon in obj.data.polygons:
        polygon.use_smooth = len(polygon.vertices) == 4
    if bevel:
        mod = obj.modifiers.new('Congés usinés', 'BEVEL')
        mod.width = bevel * MM
        mod.segments = 4
        mod = obj.modifiers.new('Normales pondérées', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
    return obj


def rod(name, start, end, radius, mat, bevel=0.45, vertices=64):
    start, end = Vector(start), Vector(end)
    return cylinder(name, radius, (end - start).length, (start + end) / 2,
                    mat, end - start, bevel, vertices)


# Base with a thin dark sealing gasket and softly rounded chrome perimeter.
lathe('01 | Joint sous embase', [(25.5, 0), (26.0, 0.5), (26.0, 1.5),
      (25.5, 2), (17, 2), (17, 0)], rubber)
lathe('02 | Rosace Ø54 mm', [(26, 1.5), (26.7, 1.8), (27, 2.4),
      (27, 5.6), (26.7, 6.2), (26, 6.5), (23, 6.5), (22.7, 6),
      (17, 6), (17, 1.5)], chrome)
lathe('03 | Corps du mitigeur Ø46 mm', [(21.8, 5.5), (22.7, 6),
      (23, 7.2), (23, 115.8), (22.8, 118.5), (22, 120.5),
      (20.2, 122), (17.8, 123), (14.2, 123.4), (13, 122),
      (13, 7), (17, 5.5)], chrome)
lathe('04 | Joint de rotation du bec', [(14.2, 121.8), (14.55, 122.2),
      (14.55, 123.3), (14.2, 123.7), (13.4, 123.7), (13.4, 121.8)], rubber)
lathe('05 | Bague pivotante', [(14.2, 123.4), (14.7, 123.8),
      (14.7, 128.1), (14.2, 128.5), (13.7, 128.5), (13.7, 123.4)], satin)

# Hollow U-shaped spout: continuous quad mesh, 1.8 mm physical wall thickness.
path = []
for i in range(29):
    path.append((0.0, 119.0 + (244.0 - 119.0) * i / 28, 0.0, 1.0))
for i in range(1, 129):
    a = math.pi - math.pi * i / 128
    path.append((105 + 105 * math.cos(a), 244 + 105 * math.sin(a), math.sin(a), -math.cos(a)))
for i in range(1, 10):
    path.append((210.0, 244.0 - 29.0 * i / 9, 0.0, -1.0))
N = 64
verts, faces = [], []
for radius in [14.0, 12.2]:
    for x, z, tx, tz in path:
        for k in range(N):
            a = TAU * k / N
            verts.append((x + tz * radius * math.cos(a), radius * math.sin(a),
                          z - tx * radius * math.cos(a)))
layer = len(path) * N
for side in range(2):
    offset = side * layer
    for j in range(len(path) - 1):
        for k in range(N):
            q = (offset + j*N+k, offset + j*N+(k+1)%N,
                 offset + (j+1)*N+(k+1)%N, offset + (j+1)*N+k)
            faces.append(q if side == 0 else tuple(reversed(q)))
for j in [0, len(path)-1]:
    for k in range(N):
        q = (j*N+k, layer+j*N+k, layer+j*N+(k+1)%N, j*N+(k+1)%N)
        faces.append(q if j == 0 else tuple(reversed(q)))
spout = mesh_object('06 | Bec col de cygne creux Ø28 mm', verts, faces, chrome)
spout['wall_thickness_mm'] = 1.8
spout['centerline_bend_radius_mm'] = 105

# Recessed aerator, retaining ring, seal and actual crossing mesh strands.
lathe('07 | Joint du mousseur', [(13.7, 213.7), (14.05, 214),
      (14.05, 215), (13.7, 215.3), (12, 215.3), (12, 213.7)], rubber, origin=(210, 0, 0))
lathe('08 | Mousseur à bague chromée', [(13.25, 207), (14, 207.8),
      (14.1, 209), (14.1, 213.5), (13.8, 214), (11.7, 214),
      (11.7, 208), (12, 207)], satin, origin=(210, 0, 0))
cylinder('09 | Fond intérieur du mousseur', 11.65, 0.8, (210, 0, 211), dark, bevel=0.1)
grid_parts = []
for i in range(-9, 10):
    p = i * 1.12
    reach = math.sqrt(11.2**2 - p**2)
    grid_parts.append(rod('Grille', (210-reach, p, 209.1), (210+reach, p, 209.1), 0.14, satin, 0, 8))
    grid_parts.append(rod('Grille', (210+p, -reach, 209.4), (210+p, reach, 209.4), 0.14, satin, 0, 8))
bpy.ops.object.select_all(action='DESELECT')
for obj in grid_parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = grid_parts[0]
bpy.ops.object.join()
bpy.context.object.name = '10 | Grille fine du mousseur'

# Independent lateral mixer control, including pivot seam and hot/cold markers.
cylinder('11 | Embase latérale de commande', 17, 12, (0, -23, 90), chrome, (0, -1, 0), 1.4)
cylinder('12 | Joint de commande', 15, 1.2, (0, -29.3, 90), rubber, (0, -1, 0), 0.15)
cylinder('13 | Bouton pivotant', 15.5, 14, (0, -36.5, 90), chrome, (0, -1, 0), 1.2)
cylinder('14 | Disque satiné de commande', 11.5, 0.6, (0, -43.4, 90), satin, (0, -1, 0), 0.3)
lever = rod('15 | Levier de réglage', (0, -36.5, 102), (13.7, -36.5, 168), 4.2, chrome, 1.8)
lever['purpose'] = 'Levier séparé et modifiable. Pose statique.'
cylinder('16 | Repère chaud', 1.7, 0.5, (-3.2, -43.9, 86.7), red, (0, -1, 0), 0.15, 32)
cylinder('17 | Repère froid', 1.7, 0.5, (3.2, -43.9, 86.7), blue, (0, -1, 0), 0.15, 32)

root = bpy.data.objects.new('ARC | Robinet — échelle réelle', None)
product.objects.link(root)
root.empty_display_size = 0.035
root['height_mm'] = 363
root['spout_reach_mm'] = 210
root['outlet_height_mm'] = 209.1
root['base_diameter_mm'] = 54
root['notes'] = 'Modèle visuel. Géométrie extérieure détaillée, sans cartouche interne ni filetage de plomberie.'
for obj in list(product.objects):
    if obj != root:
        obj.parent = root

# Product-only GLB: camera, lights and backdrop are deliberately unselected.
bpy.ops.object.select_all(action='DESELECT')
for obj in product.objects:
    obj.select_set(True)
bpy.context.view_layer.objects.active = spout
bpy.ops.export_scene.gltf(filepath=str(OUT / 'robinet_chrome.glb'),
                          export_format='GLB', use_selection=True,
                          export_apply=True, export_extras=True)

# A compact studio with large softboxes reflected across the chrome.
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.0004))
floor = link(bpy.context.object, studio)
floor.name = 'Fond infini'
floor.data.materials.append(floor_mat)


def aim(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


def area(name, pos, power, color, size, size_y, target):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = power
    data.color = color
    data.shape = 'RECTANGLE'
    data.size = size
    data.size_y = size_y
    obj = bpy.data.objects.new(name, data)
    studio.objects.link(obj)
    obj.location = pos
    aim(obj, target)
    return obj


area('Softbox | Gauche', (-0.36, -0.28, 0.55), 38, (0.86, 0.92, 1), 0.22, 0.75, (0.08, 0, 0.18))
area('Softbox | Droite', (0.50, 0.10, 0.50), 52, (1, 0.89, 0.74), 0.18, 0.65, (0.1, 0, 0.2))
area('Softbox | Contour', (-0.08, 0.32, 0.29), 46, (0.83, 0.91, 1), 0.15, 0.55, (0.08, 0, 0.2))
area('Softbox | Face', (0.15, -0.55, 0.22), 12, (1, 1, 1), 0.06, 0.55, (0.06, 0, 0.2))
area('Softbox | Plafond', (0.05, 0.03, 0.75), 22, (1, 0.96, 0.9), 0.5, 0.5, (0.05, 0, 0))

world = bpy.data.worlds.new('Ambiance studio')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (0.26, 0.29, 0.34, 1)
world.node_tree.nodes['Background'].inputs[1].default_value = 0.38
scene.world = world

camera_data = bpy.data.cameras.new('Caméra produit')
camera = bpy.data.objects.new('Caméra produit', camera_data)
studio.objects.link(camera)
camera.location = (0.59, -0.95, 0.48)
aim(camera, (0.09, 0, 0.182))
camera_data.type = 'ORTHO'
camera_data.ortho_scale = 0.465
camera_data.lens = 65
camera_data.clip_start = 0.001
scene.camera = camera

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 72
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 10
scene.render.threads_mode = 'FIXED'
scene.render.threads = 12
scene.render.resolution_x = 1500
scene.render.resolution_y = 1500
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = str(OUT / 'robinet_chrome.png')
scene.view_settings.view_transform = 'AgX'
scene.render.film_transparent = False

# Set up a useful view when the file opens interactively.
bpy.ops.object.select_all(action='DESELECT')
spout.select_set(True)
bpy.context.view_layer.objects.active = spout
for screen in bpy.data.screens:
    for area_ui in screen.areas:
        if area_ui.type == 'VIEW_3D':
            space = area_ui.spaces.active
            space.clip_start = 0.001
            space.region_3d.view_distance = 0.62
            space.region_3d.view_location = (0.09, 0, 0.18)
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.shading.type = 'MATERIAL'

# Mesh audit: disconnected product parts are intentional; every component is closed.
import bmesh
audit = []
for obj in product.objects:
    if obj.type == 'MESH':
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        audit.append({'object': obj.name, 'vertices': len(bm.verts), 'faces': len(bm.faces),
                      'boundary_edges': sum(e.is_boundary for e in bm.edges),
                      'nonmanifold_edges': sum(not e.is_manifold for e in bm.edges)})
        bm.free()
report = {'blender': bpy.app.version_string, 'units': 'metres',
          'dimensions_mm': dict(height=363, reach=210, base_diameter=54, outlet_height=209.1),
          'mesh_audit': audit}
(OUT / 'verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'robinet_chrome.blend'))
print('MODEL_READY', json.dumps({'parts': len(audit), 'faces': sum(x['faces'] for x in audit)}), flush=True)
bpy.ops.render.render(write_still=True)
print('RENDER_READY', str(OUT / 'robinet_chrome.png'), flush=True)
# Avoid an audio-library shutdown hang observed in this host Blender build.
os._exit(0)
