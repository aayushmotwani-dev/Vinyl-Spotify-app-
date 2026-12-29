"""Small kit for top-down product renders in Blender. One unit is the radius of the watch."""
import bpy, bmesh, math, os
from math import sin, cos, pi, radians
from mathutils import Matrix, Vector

FONT_DIN = 'C:/Windows/Fonts/bahnschrift.ttf'

def reset(px, ortho, py=None, samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = samples; s.cycles.use_denoising = True
    s.cycles.max_bounces = 6
    s.render.film_transparent = True; s.cycles.film_transparent_glass = True
    s.render.resolution_x = px; s.render.resolution_y = py or px
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = ortho; cam.location = (0, 0, 10); s.camera = cam
    return s

def world(strength=0.35, top=(1, 1, 1), low=(0.02, 0.02, 0.025)):
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = next(x for x in n if x.type == 'BACKGROUND'); bg.inputs[1].default_value = strength
    t = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ'); r = n.new('ShaderNodeValToRGB'); a = n.new('ShaderNodeMath'); m = n.new('ShaderNodeMath')
    l.new(t.outputs['Generated'], sep.inputs[0]); m.operation = 'MULTIPLY'; m.inputs[1].default_value = 0.55; l.new(sep.outputs['Y'], m.inputs[0])
    a.operation = 'ADD'; a.inputs[1].default_value = 0.45; l.new(m.outputs[0], a.inputs[0]); l.new(a.outputs[0], r.inputs[0])
    e = r.color_ramp.elements; e[0].position = 0.15; e[0].color = (*low, 1); e[1].position = 0.85; e[1].color = (*top, 1)
    l.new(r.outputs[0], bg.inputs[0])

def area(loc, size, power, color=(1, 1, 1), sy=None):
    d = bpy.data.lights.new('a', 'AREA'); d.energy = power; d.size = size; d.color = color
    if sy: d.shape = 'RECTANGLE'; d.size_y = sy
    o = bpy.data.objects.new('a', d); o.location = loc
    o.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(o); return o

def studio(k=1.0):
    world(0.5 * k)
    area((-2.6, 3.4, 4.2), 2.6, 230 * k)
    area((-2.0, 2.3, 7.5), 2.6, 32 * k)      # gives the sloped bezels their highlight
    area((3.8, 1.2, 3.0), 1.0, 70 * k, (0.92, 0.96, 1), 4)
    area((-1.0, -4.2, 2.4), 3.0, 40 * k, (1, 0.96, 0.9), 0.6)

def mat(name, color, rough=0.4, metal=0.0, coat=0.0, aniso=0.0, radial=False, emit=0, bump=None, spec=0.5):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); i = b.inputs
    i['Base Color'].default_value = (*color, 1); i['Roughness'].default_value = rough; i['Metallic'].default_value = metal
    i['Coat Weight'].default_value = coat; i['Coat Roughness'].default_value = 0.03; i['Specular IOR Level'].default_value = spec
    if emit: i['Emission Color'].default_value = (*color, 1); i['Emission Strength'].default_value = emit
    if aniso:
        i['Anisotropic'].default_value = aniso
        t = nt.nodes.new('ShaderNodeTangent'); t.direction_type = 'RADIAL'; t.axis = 'Z'; nt.links.new(t.outputs[0], i['Tangent'])
        if radial: i['Anisotropic Rotation'].default_value = 0.25
    if bump:
        kind, scale, strength = bump
        tex = nt.nodes.new('ShaderNodeTexNoise'); tex.inputs['Scale'].default_value = scale; tex.inputs['Detail'].default_value = 6
        c = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); nt.links.new(c.outputs['Object'], mp.inputs[0]); nt.links.new(mp.outputs[0], tex.inputs['Vector'])
        if kind == 'brush': mp.inputs['Scale'].default_value = (0.02, 1, 1)
        bn = nt.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = strength; bn.inputs['Distance'].default_value = 0.01
        nt.links.new(tex.outputs[0], bn.inputs['Height']); nt.links.new(bn.outputs[0], i['Normal'])
    return m

def add(bm, m, angle=35):
    me = bpy.data.meshes.new('m'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=radians(angle)); me.materials.append(m)
    o = bpy.data.objects.new('m', me); bpy.context.scene.collection.objects.link(o); return o

def lathe(profile, m, segs=256, angle=35):
    """Turns (radius, height) points around Z."""
    bm = bmesh.new(); rings = []
    for r, z in profile:
        rings.append([bm.verts.new((0, 0, z))] if r == 0 else [bm.verts.new((r * cos(2*pi*k/segs), r * sin(2*pi*k/segs), z)) for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            q = (k + 1) % segs
            if len(a) == 1: bm.faces.new((a[0], b[k], b[q]))
            elif len(b) == 1: bm.faces.new((a[k], a[q], b[0]))
            else: bm.faces.new((a[k], a[q], b[q], b[k]))
    return add(bm, m, angle)

def prism(points, z0, h, m, bevel=0.0, turn=0.0, segs=3):
    """Extrudes a flat outline. turn is clockwise degrees from 12 o'clock."""
    bm = bmesh.new(); vs = [bm.verts.new((x, y, z0)) for x, y in points]
    f = bm.faces.new(vs); r = bmesh.ops.extrude_face_region(bm, geom=[f]); top = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
    for v in top: v.co.z = z0 + h
    if bevel:
        ed = [e for e in bm.edges if all(abs(v.co.z - z0 - h) < 1e-6 for v in e.verts)]
        bmesh.ops.bevel(bm, geom=ed, offset=bevel, segments=segs, profile=0.5, affect='EDGES')
    bm.transform(Matrix.Rotation(-radians(turn), 4, 'Z')); o = add(bm, m)
    for p in o.data.polygons:
        if abs(p.normal.z) > .999: p.use_smooth = False   # large flat faces must not pick up the bevel normals
    return o

def box(w, h, cx=0, cy=0): return [(cx-w/2, cy-h/2), (cx+w/2, cy-h/2), (cx+w/2, cy+h/2), (cx-w/2, cy+h/2)]
def disc(r, cx=0, cy=0, n=64): return [(cx + r*cos(2*pi*k/n), cy + r*sin(2*pi*k/n)) for k in range(n)]
def rrect(w, h, r, cx=0, cy=0, n=16):
    out = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n + 1):
            a = radians(a0 + 90 * k / n); out.append((cx + sx*(w/2-r) + r*cos(a), cy + sy*(h/2-r) + r*sin(a)))
    return out

def text(t, size, x, y, z, m, turn=0.0, font=FONT_DIN, depth=0.002, spacing=1.0, bold=False):
    c = bpy.data.curves.new('t', 'FONT'); c.body = t; c.size = size; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.extrude = depth; c.space_character = spacing
    if bold: c.offset = size * 0.018
    c.font = bpy.data.fonts.load(font, check_existing=True); c.materials.append(m)
    o = bpy.data.objects.new('t', c)
    a = -radians(turn); o.location = (x*cos(a) - y*sin(a), x*sin(a) + y*cos(a), z); o.rotation_euler = (0, 0, a)
    bpy.context.scene.collection.objects.link(o); return o

def render(name):
    s = bpy.context.scene; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.render.filepath = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', name + '.png'); bpy.ops.render.render(write_still=True)

def frame(outer, inner, z0, h, m, bevel=0.0):
    """A flat plate with one hole."""
    bm = bmesh.new(); edges = []
    for pts in (outer, inner):
        vs = [bm.verts.new((x, y, z0)) for x, y in pts]
        edges += [bm.edges.new((vs[k], vs[(k+1) % len(vs)])) for k in range(len(vs))]
    bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=edges)
    r = bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    for v in r['geom']:
        if isinstance(v, bmesh.types.BMVert): v.co.z = z0 + h
    if bevel:
        ed = [e for e in bm.edges if all(abs(v.co.z - z0 - h) < 1e-6 for v in e.verts) and any(abs(f.normal.z) < .5 for f in e.link_faces)]
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ed = [e for e in bm.edges if all(abs(v.co.z - z0 - h) < 1e-6 for v in e.verts) and len(e.link_faces) == 2 and abs(e.link_faces[0].normal.z - e.link_faces[1].normal.z) > .5]
        bmesh.ops.bevel(bm, geom=ed, offset=bevel, segments=2, profile=0.5, affect='EDGES')
    o = add(bm, m)
    for p in o.data.polygons:
        if abs(p.normal.z) > .999: p.use_smooth = False
    return o

def bar(x0, y0, x1, y1, w, z0, h, m, bevel=0.0):
    """A straight beam between two points."""
    dx, dy = x1 - x0, y1 - y0; L = math.hypot(dx, dy); nx, ny = -dy/L*w/2, dx/L*w/2
    return prism([(x0-nx, y0-ny), (x1-nx, y1-ny), (x1+nx, y1+ny), (x0+nx, y0+ny)], z0, h, m, bevel, segs=2)

def stone(name, a, b, scale=3, rough=0.55, grain=120, sss=0.0, vein=False):
    m = mat(name, a, rough, bump=('n', grain, .12)); nt = m.node_tree
    p = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 8; n.inputs['Distortion'].default_value = 1.6 if vein else .3
    c = nt.nodes.new('ShaderNodeTexCoord'); r = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(c.outputs['Object'], n.inputs['Vector']); nt.links.new(n.outputs[0], r.inputs[0])
    e = r.color_ramp.elements
    if vein: e[0].position, e[1].position = .47, .53; e[0].color, e[1].color = (*a, 1), (*a, 1); x = e.new(.50); x.color = (*b, 1)
    else: e[0].position, e[1].position = .35, .65; e[0].color, e[1].color = (*a, 1), (*b, 1)
    nt.links.new(r.outputs[0], p.inputs['Base Color'])
    if sss: p.inputs['Subsurface Weight'].default_value = sss; p.inputs['Subsurface Radius'].default_value = (.08, .06, .05)
    return m

def around_y(o):
    o.data.transform(Matrix.Rotation(-pi/2, 4, 'X')); return o
