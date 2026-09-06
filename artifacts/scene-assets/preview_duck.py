import bpy, math
from mathutils import Vector
from pathlib import Path
ROOT=Path('/home/legoussejerome/dev/clones/Water2D')
scene=next(s for s in reversed(list(bpy.data.scenes)) if s.name.startswith('Water2D | Bassin'))
previous=bpy.context.window.scene
try:
    bpy.context.window.scene=scene
    for o in scene.objects:
        if o.type=='MESH' and max(o.dimensions)>10:o.hide_render=True
    world=bpy.data.worlds.new('Studio doux | Canard');world.use_nodes=True
    world.node_tree.nodes['Background'].inputs[0].default_value=(.32,.38,.46,1)
    world.node_tree.nodes['Background'].inputs[1].default_value=.5
    scene.world=world
    camdata=bpy.data.cameras.new('Caméra canard');cam=bpy.data.objects.new('Caméra canard',camdata);scene.collection.objects.link(cam)
    cam.location=(3.2,-4.1,2.1);target=Vector((0,0,.2));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();camdata.type='ORTHO';camdata.ortho_scale=3.5;scene.camera=cam
    for name,p,power,size in [('Key',(1,-2,4),330,4),('Rim',(-3,1,2),250,3)]:
        d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size
        o=bpy.data.objects.new(name,d);scene.collection.objects.link(o);o.location=p;o.rotation_euler=(Vector((0,0,0))-o.location).to_track_quat('-Z','Y').to_euler()
    scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
    scene.render.resolution_x=850;scene.render.resolution_y=750;scene.render.resolution_percentage=100
    scene.render.film_transparent=True;scene.render.filepath=str(ROOT/'artifacts/scene-assets/canard_preview.png')
    bpy.ops.render.render(write_still=True,scene=scene.name)
    result={'image':scene.render.filepath}
finally:bpy.context.window.scene=previous
