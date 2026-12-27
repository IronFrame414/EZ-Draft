# EZD-3140 (2.5D build spec "Rendering pipeline > Flow of one render" step 4: the worker "starts Blender with no
# window, and runs a script that builds the scene from the job ... sets lights and camera, and renders with Cycles";
# "Image rules": "Blender's denoiser is allowed because it removes grain without adding content"): the scene script.
#
# Run by Blender's own Python, never by the app (Blender is GPL; it stays a separate program, "Libraries"):
#   blender -b --factory-startup --python-exit-code 1 -P build_scene.py -- <job folder>
# It reads only the job folder (worker/src/runner.ts JOB_FILES): imports model.glb, adds one light per entry of
# scene.json, sets the camera and the output size, sets the engine to Cycles with the denoiser on and no other image
# change, and writes one PNG, render.png (worker/src/blender-runner.ts BLENDER_OUTPUT), into the folder. It imports
# nothing from the network. Materials are EZD-3141; the GPU device (Metal) and the pinned version are EZD-3142;
# sample counts per quality level are EZD-3145.
#
# Frames: scene.json positions are the glTF's (metres, Y up, app/src/lib/renders/scene.ts). Blender's glTF importer
# turns Y up into Z up, so a point (x, y, z) of the glTF is (x, -z, y) in Blender; lights and the camera get the same
# turn so they land where the meshes did. The camera's fov is the 3D view's (three.js), which is vertical.
import json
import math
import os
import sys

import bpy
from mathutils import Vector

SCENE_FILE_VERSION = 1
MODEL_FILE = 'model.glb'
SCENE_FILE = 'scene.json'
OUTPUT_FILE = 'render.png'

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
# Cycles' samples until EZD-3145 sets them per quality level.
SAMPLES = 128


def fail(message):
    print('build_scene: ' + message, file=sys.stderr)
    sys.exit(1)


def job_folder():
    argv = sys.argv
    if '--' not in argv:
        fail('no job folder given')
    rest = argv[argv.index('--') + 1:]
    if len(rest) != 1:
        fail('expected one job folder')
    folder = os.path.realpath(rest[0])
    if not os.path.isdir(folder):
        fail('the job folder is missing')
    return folder


FOLDER = job_folder()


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


def set_render(scene, output):
    render = scene.render
    render.engine = 'CYCLES'
    scene.cycles.samples = SAMPLES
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


def main():
    job = read_scene()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=job_file(MODEL_FILE))
    scene = bpy.context.scene
    set_world(scene)
    add_lights(scene, job.get('lights', []))
    set_camera(scene, job['camera'])
    set_render(scene, job['output'])
    bpy.ops.render.render(write_still=True)


main()
