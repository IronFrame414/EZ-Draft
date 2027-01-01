# EZD-3140 (2.5D build spec "Rendering pipeline > Flow of one render" step 4: the worker "starts Blender with no
# window, and runs a script that builds the scene from the job ... sets lights and camera, and renders with Cycles";
# "Image rules": "Blender's denoiser is allowed because it removes grain without adding content"): the scene script.
#
# Run by Blender's own Python, never by the app (Blender is GPL; it stays a separate program, "Libraries"):
#   blender -b --factory-startup --python-exit-code 1 -P build_scene.py -- <job folder>
# It reads only the job folder (worker/src/runner.ts JOB_FILES): imports model.glb, adds one light per entry of
# scene.json, sets the camera and the output size, sets the engine to Cycles with the denoiser on and no other image
# change, and writes one PNG, render.png (worker/src/blender-runner.ts BLENDER_OUTPUT), into the folder. It imports
# nothing from the network. Sample counts per quality level are EZD-3145.
#
# Device (EZD-3142, "Render worker": "Cycles uses the Mac's GPU through Metal"): the worker passes the device choice
# after the folder (`-- <folder> --device METAL`, worker/src/blender-version.ts BLENDER_DEVICE). The script turns on
# Cycles' GPU rendering through that device type, uses every such device, and prints their names to Blender's log; when
# Blender finds none it fails rather than render on the CPU. The pinned Blender version is checked by the worker.
#
# Materials (EZD-3141): the worker writes material-plan.json (worker/src/material-plan.ts) into the folder, and this
# script only applies each entry to the mesh of the same name; every size, scale, turn and offset is worked out there.
# The glTF carries no texture coordinates, so each face gets its surface coordinates here (metres from the corner of
# its flat side: u along the face, v up it; a floor or counter u along x and v along y), and the plan's `uv` map turns
# them into the image's. A tile's unit image is painted with numpy (shipped with Blender) from the plan's pixel maps.
#
# Frames: scene.json positions are the glTF's (metres, Y up, app/src/lib/renders/scene.ts). Blender's glTF importer
# turns Y up into Z up, so a point (x, y, z) of the glTF is (x, -z, y) in Blender; lights and the camera get the same
# turn so they land where the meshes did. The camera's fov is the 3D view's (three.js), which is vertical.
import json
import math
import os
import sys

import bmesh
import bpy
import numpy
from mathutils import Vector

SCENE_FILE_VERSION = 1
MODEL_FILE = 'model.glb'
SCENE_FILE = 'scene.json'
OUTPUT_FILE = 'render.png'
PLAN_FILE = 'material-plan.json'
MATERIAL_PLAN_VERSION = 1
UV_LAYER = 'surface'

# One fixed light per fixture type (scene.ts: "Light strength is not in the model; the scene script applies one fixed
# strength per type"). Watts are Blender's light power. vault/build/assumptions/EZD-3140.md.
LIGHTS = {
    'recessed_light': {'kind': 'SPOT', 'watts': 60.0, 'spot_deg': 120.0},
    'pendant': {'kind': 'POINT', 'watts': 60.0},
    'wall_sconce': {'kind': 'POINT', 'watts': 40.0},
    'ceiling_fan': {'kind': 'POINT', 'watts': 60.0},
}
LIGHT_RADIUS_M = 0.05
# A ceiling light sits at the ceiling's height; it is moved this far down so it is not inside the ceiling's face.
CEILING_DROP_M = 0.0254
CEILING_TYPES = ('recessed_light', 'pendant', 'ceiling_fan')
# Blender's own default world: a dim even gray, so a room with no light fixtures is not black.
WORLD_GRAY = 0.05
# Cycles' samples for a scene.json with no output.samples (one written before EZD-3145). EZD-3145: scene.json's
# output.samples is the render's quality level's sample count (app/src/lib/renders/quality.ts), used when present.
SAMPLES = 128


def fail(message):
    print('build_scene: ' + message, file=sys.stderr)
    sys.exit(1)


DEVICES = ('METAL',)


def job_args():
    """The job folder and the device choice, from `-- <folder> --device <device>`."""
    argv = sys.argv
    if '--' not in argv:
        fail('no job folder given')
    rest = argv[argv.index('--') + 1:]
    if len(rest) != 3 or rest[1] != '--device':
        fail('expected one job folder and --device')
    if rest[2] not in DEVICES:
        fail('the device must be one of ' + ', '.join(DEVICES))
    folder = os.path.realpath(rest[0])
    if not os.path.isdir(folder):
        fail('the job folder is missing')
    return folder, rest[2]


FOLDER, DEVICE = job_args()


def job_file(name):
    """A file of the job folder; refuses any name that would land outside it."""
    path = os.path.realpath(os.path.join(FOLDER, name))
    if os.path.commonpath([FOLDER, path]) != FOLDER or path == FOLDER:
        fail('a file outside the job folder was named')
    return path


def to_blender(p):
    """A glTF point (metres, Y up) in Blender's frame (Z up)."""
    return Vector((float(p[0]), -float(p[2]), float(p[1])))


def read_scene():
    with open(job_file(SCENE_FILE), 'r', encoding='utf-8') as f:
        scene = json.load(f)
    if not isinstance(scene, dict) or scene.get('version') != SCENE_FILE_VERSION:
        fail('scene.json is not version %d' % SCENE_FILE_VERSION)
    return scene


def add_lights(scene, lights):
    for entry in lights:
        kind = entry.get('type')
        spec = LIGHTS.get(kind)
        if spec is None:
            fail('unknown light type')
        data = bpy.data.lights.new(name='light-' + str(entry.get('id')), type=spec['kind'])
        data.energy = spec['watts']
        data.shadow_soft_size = LIGHT_RADIUS_M
        if spec['kind'] == 'SPOT':
            data.spot_size = math.radians(spec['spot_deg'])
        obj = bpy.data.objects.new(name=data.name, object_data=data)
        location = to_blender(entry['position'])
        if kind in CEILING_TYPES:
            location.z -= CEILING_DROP_M
        obj.location = location
        # A spot light shines along its own -Z, which is straight down when unturned.
        scene.collection.objects.link(obj)


def set_camera(scene, camera):
    data = bpy.data.cameras.new(name='camera')
    data.sensor_fit = 'VERTICAL'
    data.angle_y = math.radians(float(camera['fov']))
    data.clip_start = 0.01
    data.clip_end = 1000.0
    obj = bpy.data.objects.new(name='camera', object_data=data)
    position = to_blender(camera['position'])
    target = to_blender(camera['target'])
    obj.location = position
    direction = target - position
    if direction.length == 0:
        fail('the camera looks at its own position')
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(obj)
    scene.camera = obj


def set_world(scene):
    world = bpy.data.worlds.new(name='world')
    world.color = (WORLD_GRAY, WORLD_GRAY, WORLD_GRAY)
    world.use_nodes = True
    background = world.node_tree.nodes.get('Background')
    if background is not None:
        background.inputs['Color'].default_value = (WORLD_GRAY, WORLD_GRAY, WORLD_GRAY, 1.0)
        background.inputs['Strength'].default_value = 1.0
    scene.world = world


def use_gpu(scene):
    """Cycles on the GPU through DEVICE (Metal), every such device on; fails when Blender finds none."""
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = DEVICE
    prefs.get_devices()
    used = []
    for device in prefs.devices:
        device.use = device.type == DEVICE
        if device.use:
            used.append(device.name)
    if not used:
        fail('no %s GPU device found' % DEVICE)
    scene.cycles.device = 'GPU'
    print('build_scene: Cycles device %s: %s' % (DEVICE, ', '.join(used)))


def set_render(scene, output):
    render = scene.render
    render.engine = 'CYCLES'
    use_gpu(scene)
    scene.cycles.samples = int(output.get('samples', SAMPLES))
    scene.cycles.use_denoising = True
    render.resolution_x = int(output['width'])
    render.resolution_y = int(output['height'])
    render.resolution_percentage = 100
    render.film_transparent = False
    # No other image change: no compositor, no sequencer, the plain view transform with no look.
    render.use_compositing = False
    render.use_sequencer = False
    view = scene.view_settings
    view.view_transform = 'Standard'
    view.look = 'None'
    view.exposure = 0.0
    view.gamma = 1.0
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_mode = 'RGB'
    render.filepath = job_file(OUTPUT_FILE)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(hex_value):
    return [int(hex_value[i:i + 2], 16) / 255.0 for i in (1, 3, 5)]


def read_plan():
    """The material plan, or None when the folder has none (the glTF's own materials stay)."""
    if not os.path.isfile(job_file(PLAN_FILE)):
        return None
    with open(job_file(PLAN_FILE), 'r', encoding='utf-8') as f:
        plan = json.load(f)
    if not isinstance(plan, dict) or plan.get('version') != MATERIAL_PLAN_VERSION:
        fail('material-plan.json is not version %d' % MATERIAL_PLAN_VERSION)
    return plan


def plan_entry(by_name, by_short, obj):
    for name in (obj.data.name, obj.name):
        if name in by_name:
            return by_name[name]
    for name in (obj.data.name, obj.name):
        if name in by_short:
            return by_short[name]
    return None


def surface_uvs(obj, uv):
    """Each face corner's (u, v) on its flat side, from that side's corner, through the plan's map."""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    layer = bm.loops.layers.uv.new(UV_LAYER)
    up = Vector((0.0, 0.0, 1.0))
    sides = {}
    for face in bm.faces:
        n = face.normal
        across = up.cross(n)
        if across.length < 1e-6:
            across, along_up = Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0))
        else:
            across.normalize()
            along_up = up
        key = (round(across.x, 4), round(across.y, 4), round(along_up.z, 4))
        sides.setdefault(key, (across, along_up, []))[2].append(face)
    for across, along_up, faces in sides.values():
        points = [(l.vert.co.dot(across), l.vert.co.dot(along_up)) for f in faces for l in f.loops]
        u0 = min(p[0] for p in points)
        v0 = min(p[1] for p in points)
        for f in faces:
            for l in f.loops:
                u = l.vert.co.dot(across) - u0
                v = l.vert.co.dot(along_up) - v0
                l[layer].uv = (uv[0] * u + uv[1] * v + uv[2], uv[3] * u + uv[4] * v + uv[5])
    bm.to_mesh(mesh)
    bm.free()


def load_image(name):
    path = job_file(name)
    if not os.path.isfile(path):
        fail('a material image is missing')
    return bpy.data.images.load(path)


def paint_tile_unit(material):
    """The tile unit's image: grout everywhere, then each tile from the one tile image by the plan's pixel maps."""
    tile = load_image(material['file'])
    tw, th = tile.size
    src = numpy.array(tile.pixels[:], dtype=numpy.float32).reshape(th, tw, 4)
    pw = int(material['pixels']['width'])
    ph = int(material['pixels']['height'])
    grout = hex_rgb(material['groutColor'])
    out = numpy.empty((ph, pw, 4), dtype=numpy.float32)
    out[:, :] = (grout[0], grout[1], grout[2], 1.0)
    cols, rows = numpy.meshgrid(numpy.arange(pw), numpy.arange(ph))
    for a, b, c, d, e, f in material['paint']:
        s = a * cols + b * rows + c
        t = d * cols + e * rows + f
        inside = (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
        si = numpy.clip((s * tw).astype(numpy.int64), 0, tw - 1)
        ti = numpy.clip((t * th).astype(numpy.int64), 0, th - 1)
        out[inside] = src[ti[inside], si[inside]]
    image = bpy.data.images.new(name='tile-unit', width=pw, height=ph, alpha=False)
    image.pixels.foreach_set(out.ravel())
    image.pack()
    return image


def make_material(name, material, neutral_hex):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get('Principled BSDF')
    kind = material['type']
    if kind in ('color', 'neutral'):
        rgb = hex_rgb(material['hex'] if kind == 'color' else neutral_hex)
        bsdf.inputs['Base Color'].default_value = tuple(srgb_to_linear(c) for c in rgb) + (1.0,)
        return mat
    image = paint_tile_unit(material) if kind == 'tile' else load_image(material['file'])
    texture = nodes.new('ShaderNodeTexImage')
    texture.image = image
    # A slab is drawn once: past its edge the surface shows its edge color, as the 3D view's clamped texture does.
    texture.extension = 'EXTEND' if kind == 'slab' else 'REPEAT'
    coords = nodes.new('ShaderNodeUVMap')
    coords.uv_map = UV_LAYER
    links = mat.node_tree.links
    links.new(coords.outputs['UV'], texture.inputs['Vector'])
    links.new(texture.outputs['Color'], bsdf.inputs['Base Color'])
    return mat


def apply_materials(plan):
    by_name = {}
    by_short = {}
    for entry in plan.get('entries', []):
        by_name[entry['name']] = entry
        if entry.get('short') is not None:
            by_short[entry['short']] = entry
    for obj in list(bpy.data.objects):
        if obj.type != 'MESH':
            continue
        entry = plan_entry(by_name, by_short, obj)
        if entry is None:
            continue
        material = entry['material']
        if 'uv' in material:
            surface_uvs(obj, material['uv'])
        obj.data.materials.clear()
        obj.data.materials.append(make_material(entry['name'], material, plan['neutralHex']))


def main():
    job = read_scene()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=job_file(MODEL_FILE))
    plan = read_plan()
    if plan is not None:
        apply_materials(plan)
    scene = bpy.context.scene
    set_world(scene)
    add_lights(scene, job.get('lights', []))
    set_camera(scene, job['camera'])
    set_render(scene, job['output'])
    bpy.ops.render.render(write_still=True)


main()
