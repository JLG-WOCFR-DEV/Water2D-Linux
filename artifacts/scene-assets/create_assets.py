import bpy, math, json
from mathutils import Vector
from pathlib import Path
ROOT = Path('/home/legoussejerome/dev/clones/Water2D')
previous = bpy.context.window.scene
scene = bpy.data.scenes.new('Water2D | Bassin et canard')
bpy.context.window.scene = scene
made = []
def material(name, color, rough=.3, metal=0):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    n=m.node_tree.nodes.get('Principled BSDF')
    n.inputs['Base Color'].default_value=(*color,1); n.inputs['Roughness'].default_value=rough; n.inputs['Metallic'].default_value=metal
    return m
def pos(p): return (p[0],-p[2],p[1])
def finish(o,name,mat):
    o.name=name; o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth=True
    made.append(o); return o
def ellipsoid(name,c,r,mat,seg=32,rings=20):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=rings,location=pos(c))
    o=bpy.context.object; o.scale=(r[0],r[2],r[1]); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(o,name,mat)
def box(name,c,size,bevel,mat):
    bpy.ops.mesh.primitive_cube_add(size=1,location=pos(c)); o=bpy.context.object
    o.scale=(size[0],size[2],size[1]); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    b=o.modifiers.new('Arêtes arrondies','BEVEL'); b.width=bevel;b.segments=4
    o.modifiers.new('Normales pondérées','WEIGHTED_NORMAL')
    return finish(o,name,mat)
def export(objects,path):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects: o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.export_scene.gltf(filepath=str(ROOT/path),export_format='GLB',use_selection=True,use_active_scene=True,export_apply=True)
try:
    ceramic=material('Céramique ivoire satinée',(.64,.68,.65),.24)
    graphite=material('Aluminium anodisé graphite',(.055,.076,.082),.28,.75)
    seal=material('Joint silicone anthracite',(.017,.024,.026),.78)
    # Coping outside the fluid boundary: a 28-unit wide ledge, top Y=307.
    for z in [-228,228]:
        box('Margelle longitudinale', (0,299,z),(484,16,28),3,ceramic)
        box('Joint sous margelle',(0,290,z),(475,2,22),.6,seal)
        box('Socle longitudinal',(0,-3,z),(484,12,24),2.5,graphite)
    for x in [-228,228]:
        box('Margelle latérale',(x,299,0),(28,16,428),3,ceramic)
        box('Joint latéral',(x,290,0),(22,2,428),.6,seal)
        box('Socle latéral',(x,-3,0),(24,12,436),2.5,graphite)
    for x in [-224,224]:
        for z in [-224,224]:
            box('Montant de verre',(x,146,z),(8,292,8),1.7,graphite)
    tank=list(made)
    export(tank,Path('public/assets/bassin/bassin_frame.glb'))
    # Match the existing local physical proxy (Y-up, forward +Z).
    yellow=material('Vinyle jaune miel',(.98,.64,.025),.32)
    wingmat=material('Ailes dorées',(.93,.50,.014),.36)
    orange=material('Bec orange',(.95,.19,.015),.29)
    black=material('Yeux laqués',(.009,.006,.004),.1)
    mouth=material('Ligne du bec',(.21,.035,.003),.48)
    parts=[]
    for name,c,r in [('Corps',(0,-.06,-.08),(.78,.56,1.08)),('Tête',(0,.62,.42),(.42,.42,.42)),('Cou',(0,.36,.23),(.29,.34,.29)),('Queue',(0,.14,-1.06),(.15,.22,.36))]:
        parts.append(ellipsoid(name,c,r,yellow))
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();body=bpy.context.object
    rem=body.modifiers.new('Fusion organique','REMESH');rem.mode='VOXEL';rem.voxel_size=.033;rem.use_smooth_shade=True
    bpy.ops.object.modifier_apply(modifier=rem.name)
    smooth=body.modifiers.new('Peau de vinyle','SMOOTH');smooth.factor=1.15;smooth.iterations=5
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    dec=body.modifiers.new('LOD web','DECIMATE');dec.ratio=.48
    duck=[body]
    for side in [-1,1]:
        duck.append(ellipsoid('Aile moulée',(side*.7,-.02,-.14),(.40,.16,.52),wingmat))
        # Three subtle overlapping feather ridges along each molded wing.
        for i in range(3):
            duck.append(ellipsoid('Relief plume',(side*(.87+i*.035),.025-i*.025,-.12-i*.12),(.11,.045,.27-i*.025),yellow,20,12))
        direction=Vector((.34*side,.16,.58)).normalized()
        c=Vector((0,.62,.42))+direction*(.42*.99)
        duck.append(ellipsoid('Œil noir',c,(.060,.060,.060),black,24,16))
        duck.append(ellipsoid('Narine',(side*.11,.607,1.002),(.025,.012,.033),mouth,16,10))
    duck.append(ellipsoid('Bec supérieur',(0,.553,.886),(.265,.077,.285),orange))
    duck.append(ellipsoid('Bec inférieur',(0,.489,.895),(.241,.042,.25),orange))
    duck.append(ellipsoid('Sourire',(0,.512,1.04),(.229,.009,.11),mouth,28,12))
    export(duck,Path('public/assets/canard/canard_vinyle.glb'))
    bpy.data.libraries.write(str(ROOT/'artifacts/scene-assets/bassin_canard.blend'),{scene})
    result={'tankParts':len(tank),'duckParts':len(duck),'blend':'artifacts/scene-assets/bassin_canard.blend'}
finally:
    bpy.context.window.scene=previous
print(json.dumps(result))
