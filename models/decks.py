"""Turntables for the web player. One unit is 10 cm. The arm follows real tonearm geometry:
spindle to pivot 215 mm, pivot to needle 230 mm. The same numbers are in src/geometry.ts."""
import sys, os; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import bpy, bmesh, numpy as np
from kit import *
SP = (-.55, 0); PIVOT = (1.20, 1.249); ARM = 2.3; OFF = radians(22); TUBE = .46
W, D = 4.5, 3.7

# ---------- helpers ----------
def tmat(name, img, rough=.45, metal=0, coat=0, scale=1, color=None, normal=None, nstr=1):
    """Material with picture textures, laid on with box mapping."""
    m = mat(name, color or (1, 1, 1), rough, metal, coat); nt = m.node_tree; b = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED')
    if img:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{HERE}/tex/{img}.png', check_existing=True); nt.links.new(t.outputs[0], b.inputs['Base Color'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{HERE}/tex/{normal}.png', check_existing=True); t.image.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs[0].default_value = nstr; nt.links.new(t.outputs[0], n.inputs['Color']); nt.links.new(n.outputs[0], b.inputs['Normal'])
    m['uv'] = scale; return m

def clear(m, alpha):
    b = next(x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); b.inputs['Alpha'].default_value = alpha; m.surface_render_method = 'BLENDED'; return m

def boxuv(o):
    me = o.data; k = me.materials[0].get('uv') if me.materials and me.materials[0] else None
    uv = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    k = k or 1
    for p in me.polygons:
        n = p.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in p.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            u = ((v.y, v.z), (v.x, v.z), (v.x, v.y))[ax]
            uv.data[li].uv = (u[0] / 4.6 * k + .5, u[1] / (4.6 * .82) * k + .5)

def tube(points, r, m, segs=14, res=10, caps=True):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = max(2, segs // 4); c.resolution_u = res; c.use_fill_caps = caps
    s = c.splines.new('BEZIER'); s.bezier_points.add(len(points) - 1)
    for b, p in zip(s.bezier_points, points): b.co = p; b.handle_left_type = b.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('c', c); bpy.context.scene.collection.objects.link(o); c.materials.append(m); return o

def rod(a, b, r, m, segs=24, r2=None):
    """Cylinder between two points, with softened ends."""
    a, b = Vector(a), Vector(b); L = (b - a).length; e = min(r, L) * .12; r2 = r if r2 is None else r2
    o = lathe([(0, 0), (r - e, 0), (r, e), (r2, L - e), (r2 - e, L), (0, L)], m, segs); o.data.transform((b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()); o.data.transform(Matrix.Translation(a)); return o

def at(o, x=0, y=0, z=0): o.data.transform(Matrix.Translation((x, y, z))) if o.type == 'MESH' else setattr(o, 'location', (o.location.x + x, o.location.y + y, o.location.z + z)); return o
def cyl(r, z0, h, m, x=0, y=0, bev=.012, segs=64): return at(lathe([(r, z0), (r, z0 + h - bev), (r - bev, z0 + h), (0, z0 + h)], m, segs), x, y)
def ring(r0, r1, z0, h, m, x=0, y=0, segs=160, bev=.006): return at(lathe([(r0, z0), (r0, z0 + h - bev), (r0 + bev, z0 + h), (r1 - bev, z0 + h), (r1, z0 + h - bev), (r1, z0)], m, segs), x, y)
def label(t, s, x, y, z, m, turn=0, **k): return text(t, s, x, y, z, m, turn, depth=.001, **k) if not turn else at(text(t, s, 0, 0, z, m, turn, depth=.001, **k), x, y)
def knurl(r, z0, h, m, x=0, y=0, n=40, d=.012):
    pts = [((r - d * (k % 2)) * cos(pi * k / n), (r - d * (k % 2)) * sin(pi * k / n)) for k in range(2 * n)]
    return at(prism(pts, z0, h, m, .008, segs=1), x, y)
def screw(x, y, z, m, dark, r=.05):
    cyl(r, z, .022, m, x, y, .008, 24); prism(box(r * 1.5, r * .26), z + .0215, .001, dark, turn=x * 70 + y * 31).data.transform(Matrix.Translation((x, y, 0)))

class Part:
    """Everything made inside the block becomes one node."""
    def __init__(s, name, origin=(0, 0, 0), **data): s.name, s.origin, s.data = name, Vector(origin), data
    def __enter__(s): s.before = set(bpy.context.scene.objects); return s
    def __exit__(s, *e):
        new = [o for o in bpy.context.scene.objects if o not in s.before and o.type in ('MESH', 'CURVE', 'FONT')]
        dg = bpy.context.evaluated_depsgraph_get(); objs = []
        for o in new:
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(o.matrix_world); q = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(q)
            if o.type != 'MESH':
                for l in list(me.uv_layers): me.uv_layers.remove(l)
            boxuv(q); objs.append(q); bpy.data.objects.remove(o)
        bpy.ops.object.select_all(action='DESELECT')
        for q in objs: q.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1: bpy.ops.object.join()
        q = bpy.context.view_layer.objects.active; q.name = s.name; q.data.transform(Matrix.Translation(-s.origin)); q.location = s.origin; s.obj = q
        q['origin'] = list(s.origin)                     # the app reads these numbers
        for k, v in s.data.items(): q[k] = v

class Front:
    """What is built flat inside the block moves to the front face: x stays, y becomes the height."""
    def __init__(s, y=-D / 2): s.y = y
    def __enter__(s): s.before = set(bpy.context.scene.objects)
    def __exit__(s, *e):
        for o in bpy.context.scene.objects:
            if o in s.before: continue
            m = Matrix.Translation((0, s.y, 0)) @ Matrix.Rotation(pi / 2, 4, 'X'); o.matrix_basis = m @ o.matrix_basis
            if 'origin' in o: o['origin'] = list(m @ Vector(o['origin']))

def lay(o, a, b):
    """Lays something that stands on the origin along the line from a to b."""
    a, b = Vector(a), Vector(b); o.data.transform((b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()); o.data.transform(Matrix.Translation(a)); return o
def ticks(x, y, z, r0, r1, a0, a1, n, m, w=.007, long=5, more=.018):
    """Marks around a dial, clockwise degrees from 12 o'clock."""
    for k in range(n):
        a = radians(a0 + (a1 - a0) * k / max(1, n - 1)); e = r1 + (more if long and k % long == 0 else 0); bar(x + r0 * sin(a), y + r0 * cos(a), x + e * sin(a), y + e * cos(a), w, z, .0012, m)
def knob(x, y, z, r, h, skirt, cap, mark):
    knurl(r, z, h * .72, skirt, x, y, max(18, int(r * 260)), .006); cyl(r * .84, z + h * .72, h * .28, cap, x, y, .010, 48); ring(r * .60, r * .64, z + h, .0015, skirt, x, y, 48, .0004)
    prism(box(.016, r * .52, x, y + r * .52), z + h, .003, mark)
def hinges(m, dark, z=0):
    for x in (-1.42, 1.42):
        prism(rrect(.42, .13, .02, x, D / 2 - .085), z, .035, m, .008, segs=2); rod((x - .17, D / 2 - .055, z + .055), (x + .17, D / 2 - .055, z + .055), .032, m, 24); rod((x - .05, D / 2 - .055, z + .055), (x + .05, D / 2 - .055, z + .055), .034, dark, 24)
        for k in (-1, 1): screw(x + k * .16, D / 2 - .118, z + .033, m, dark, .018)
def jack(x, y, z, metal, dark, r=.052): ring(r * .62, r, z, .016, metal, x, y, 40, .005); cyl(r * .62, z, .003, dark, x, y, .001, 32); lay(prism(disc(r * 1.25, n=6), 0, .008, metal, .002), (x, y, z), (x, y, z + 1))
def vu(x, y, z, face, ink, red, rim):
    prism(rrect(.70, .36, .03, x, y), z, .022, rim, .006, segs=2); prism(rrect(.62, .285, .015, x, y), z + .0215, .002, face); cx, cy = x, y - .175
    for k in range(13): a = radians(-46 + 92 * k / 12); q = .285 if k % 3 else .300; bar(cx + .255 * sin(a), cy + .255 * cos(a), cx + q * sin(a), cy + q * cos(a), .007, z + .0236, .0008, red if k > 8 else ink)
    for k in range(9): a, b = (radians(-46 + 92 * (.68 + .32 * (k + q) / 9)) for q in (0, 1)); bar(cx + .25 * sin(a), cy + .25 * cos(a), cx + .25 * sin(b), cy + .25 * cos(b), .010, z + .0236, .0008, red)
    label('VU', .055, x, y - .035, z + .0236, ink)
def vuneedle(n, x, y, z, m, hub):
    with Part(f'Needle{n}', (x, y - .13, 0)): bar(x, y - .13, x, y + .115, .008, z + .0275, .002, m); cyl(.034, z + .024, .012, hub, x, y - .13, .004, 24)

# ---------- shared parts ----------
def platter(metal, mat_, dots=None, rim=None, matring=None):
    with Part('Platter', (*SP, 0)):
        x, y = SP
        at(lathe([(1.40, .02), (1.62, .02), (1.66, .05), (1.66, .165), (1.645, .185), (1.60, .197), (1.565, .200), (1.555, .186), (0, .186)], metal, 256, 30), x, y)
        if dots:
            for row, n, z, s in ((0, 140, .060, .011), (1, 132, .092, .013), (2, 126, .124, .015), (3, 120, .152, .011)):
                bm = bmesh.new()
                for k in range(n):
                    a = 2 * pi * k / n; vs = [bm.verts.new((x + 1.6612 * cos(a + s * .72 * u), y + 1.6612 * sin(a + s * .72 * u), z + s * v)) for u, v in ((-1, 0), (-.5, -.87), (.5, -.87), (1, 0), (.5, .87), (-.5, .87))]; bm.faces.new(vs)
                add(bm, dots)
        if rim: ring(1.575, 1.592, .198, .004, rim, x, y, 256, .001)
        at(lathe([(1.545, .186), (1.545, .200), (1.538, .206), (.56, .206), (.52, .200), (.10, .200), (0, .200)], mat_, 160), x, y)
        for r in ((1.42, 1.25, 1.08, .91, .74) if matring else ()): ring(r - .012, r + .012, .205, .004, matring, x, y, 128, .002)
        at(lathe([(.075, .2), (.075, .204), (.036, .206), (.036, .290), (.031, .312), (.018, .327), (0, .331)], metal, 40), x, y)
        for r in (1.655, 1.648): ring(r - .003, r, .186 if r < 1.65 else .176, .0015, metal, x, y, 256, .0004)

def arm(metal, body, shell, accent, shape='S', weight=None):
    weight = weight or metal; px, py = PIVOT; o = (px, py, TUBE)
    hx, hy = .38 * sin(OFF), -ARM + .38 * cos(OFF)                      # where tube and headshell meet
    wires = [mat(f'lead{k}', c, .4) for k, c in enumerate(((.55, .02, .02), (.02, .10, .50), (.02, .32, .08), (.80, .80, .78)))]
    with Part('Arm', o):
        P = lambda x, y, z=TUBE: (px + x, py + y, z)
        if shape == 'S': tube([P(0, .12), P(0, -.62), P(.035, -1.05), P(.165, -1.52), P(hx + .02, hy + .05)], .034, metal, 24, 16)
        else: rod(P(0, .12), P(hx, hy), .036, metal, 32); rod(P(0, -.30), P(hx * .22, -.30 + (hy + .30) * .06), .041, body, 32)
        # bearing block with its cap and side screws
        prism(rrect(.17, .27, .045, px, py), TUBE - .095, .19, body, .018, segs=3); cyl(.058, TUBE + .095, .022, metal, px, py, .007, 40); prism(box(.075, .012, px, py), TUBE + .1172, .001, shell)
        rod(P(-.15, 0), P(.15, 0), .022, metal); rod(P(0, -.17), P(0, -.12), .050, metal, 32)
        # counterweight: shaft, number ring, turned weight with a grip
        rod(P(0, .10), P(0, .30), .030, metal); rod(P(0, .175), P(0, .235), .138, accent, 64); rod(P(0, .245), P(0, .50), .152, weight, 64); lay(knurl(.157, 0, .085, weight, n=54, d=.006), P(0, .385), P(0, .47)); rod(P(0, .50), P(0, .512), .118, body, 48); rod(P(0, .512), P(0, .522), .045, metal, 32)
        for k in range(20):
            a = 2 * pi * k / 20; b = prism(box(.006, .030 if k % 5 == 0 else .018), 0, .0014, shell); b.data.transform(Matrix.Translation((0, 0, .1378))); b.data.transform(Matrix.Rotation(a, 4, 'Y')); b.data.transform(Matrix.Translation(P(0, .205)))
        d = Vector((-sin(OFF), -cos(OFF), 0)); n = Vector((cos(OFF), -sin(OFF), 0)); c = Vector(P(hx, hy)); tip = Vector(P(0, -ARM, 0))
        rod(c - d * .10, c + d * .05, .052, metal, 40); lay(knurl(.060, 0, .055, body, n=26, d=.006), c - d * .055, c); rod(c + d * .020, c + d * .030, .056, body, 32)
        def slab(a, b, w0, w1, z, h, m, bev=.008):
            pa, pb = c + d * a, c + d * b; q = [pa + n * w0, pb + n * w1, pb - n * w1, pa - n * w0]; return prism([(v.x, v.y) for v in q][::-1], z, h, m, bev, segs=2)
        slab(.035, .12, .040, .066, TUBE - .035, .028, shell); slab(.118, .47, .066, .086, TUBE - .035, .028, shell)
        for s in (-1, 1): q0, q1 = c + d * .17 + n * s * .040, c + d * .205 + n * s * .042; bar(q0.x, q0.y, q1.x, q1.y, .016, TUBE - .0068, .0006, accent)      # finger holes
        q0, q1 = c + d * .425 + n * .05, c + d * .425 - n * .05; bar(q0.x, q0.y, q1.x, q1.y, .010, TUBE - .0068, .0008, accent)
        # cartridge, its body in two steps, and the four leads
        slab(.20, .43, .066, .066, TUBE - .060, .026, body, .004); slab(.21, .445, .058, .062, TUBE - .125, .066, body); slab(.27, .462, .050, .034, TUBE - .185, .062, accent)
        for k, w in enumerate(wires):
            s = (k - 1.5) * .026; e = c + d * .055 + n * s * .6; m = c + d * .13 + n * s * 2.1; f = c + d * .215 + n * s; tube([(*e.xy, TUBE - .045), (*m.xy, TUBE - .085), (*f.xy, TUBE - .09)], .0065, w, 8, 6)
        for s in (-1, 1):
            v = c + d * .30 + n * s * .050; cyl(.017, TUBE - .007, .010, metal, v.x, v.y, .003, 20); q = n * .013; bar(v.x - q.x, v.y - q.y, v.x + q.x, v.y + q.y, .004, TUBE + .0032, .0006, shell)
        lift = c + d * .40 + n * .080; e = lift + n * .17 + d * .03; tube([(*lift.xy, TUBE - .02), ((lift.x + e.x) / 2, (lift.y + e.y) / 2, TUBE - .022), (*e.xy, TUBE + .040)], .011, metal, 12, 8)
        rod((tip.x - d.x * .085, tip.y - d.y * .085, TUBE - .178), (tip.x, tip.y, .250), .006, metal, 10, .004); rod((tip.x, tip.y, .235), (tip.x, tip.y, .256), .0015, metal, 8, .005)

LEVER = (PIVOT[0] + .36, PIVOT[1] - .30)
DIAL = (PIVOT[0] + .60, PIVOT[1] + .30)
def armbase(metal, body, accent, ink=None, dial=True):
    """The fixed parts. armmoves makes the ones that move."""
    ink = ink or body; px, py = PIVOT
    at(lathe([(.47, 0), (.47, .020), (.455, .032), (.435, .034), (.430, .026), (.375, .026), (.370, .034)], metal, 128), px, py); ticks(px, py, .0262, .385, .412, 0, 354, 60, ink, .005, 5, .010)
    at(lathe([(.370, .034), (.370, .062), (.352, .078), (.335, .080), (.330, .070), (.215, .070), (.210, .082)], body, 128), px, py); at(lathe([(.210, .07), (.205, .100), (.165, .118), (.160, .24), (.175, .25), (.175, .275), (0, .275)], metal, 96), px, py)
    for k in range(3): a = radians(30 + 120 * k); screw(px + .272 * cos(a), py + .272 * sin(a), .069, metal, ink, .026)
    # the yoke that carries the bearing
    prism(rrect(.52, .17, .05, px, py), .245, .045, metal, .012, segs=3)
    for s in (-1, 1): prism(rrect(.060, .17, .022, px + s * .228, py), .28, .235, metal, .018, segs=3); rod((px + s * .285, py, TUBE), (px + s * .105, py, TUBE), .034, body, 32, .012); rod((px + s * .262, py, TUBE), (px + s * .275, py, TUBE), .044, metal, 6)
    # rest for the parked arm
    a = radians(265.5); q = (px + cos(a) * 1.02, py + sin(a) * 1.02); at(lathe([(.082, 0), (.082, .014), (.050, .026), (.040, .05), (.040, TUBE - .10), (0, TUBE - .10)], metal, 40), *q)
    prism(rrect(.18, .085, .025, *q), TUBE - .105, .055, body, .012, segs=3)
    for s in (-1, 1): prism(rrect(.030, .085, .013, q[0] + s * .066, q[1]), TUBE - .055, .085, body, .010, segs=3)
    lx, ly = LEVER; cyl(.075, 0, .020, metal, lx, ly, .006, 40); cyl(.050, .02, .095, body, lx, ly, .012, 32)
    rod((px + .02, py - .52, 0), (px + .02, py - .52, TUBE - .09), .020, metal, 20)
    if dial: ticks(*DIAL, .001 if dial is True else dial, .118, .134, -120, 120, 13, ink, .006, 3, .014)

def armmoves(metal, body, accent, dial=True):
    px, py = PIVOT; lx, ly = LEVER; z = .13
    with Part('Lever', (lx, ly, z)):
        rod((lx - .035, ly + .043, z), (lx + .035, ly - .043, z), .036, metal, 24); e = (lx + .19, ly - .232, z + .075); tube([(lx, ly, z), (lx + .09, ly - .11, z + .02), e], .014, metal, 14, 8); rod((e[0] - .012, e[1] + .015, e[2] - .005), (e[0] + .052, e[1] - .063, e[2] + .021), .027, accent, 24, .022)
    with Part('Lift', (px, py, 0)):
        A = [radians(234 + 40 * k / 24) for k in range(25)]; prism([(px + .535 * cos(a), py + .535 * sin(a)) for a in A] + [(px + .495 * cos(a), py + .495 * sin(a)) for a in A[::-1]], TUBE - .092, .024, body, .008, segs=2)
        rod((px + .02, py - .52, TUBE - .2), (px + .02, py - .52, TUBE - .075), .013, metal, 16)
    if dial:
        with Part('Shuffle', (*DIAL, 0)): knob(*DIAL, 0, .098, .115, body, metal, accent)

def slider(metal, dark, ink, accent, x=1.86, y=-.62, L=1.15, plate=None):
    z = .018 if plate else 0
    if plate:
        prism(rrect(.46, L + .36, .035, x, y), 0, .018, plate, .006, segs=2)
        for s in (-1, 1): screw(x + .165, y + s * (L / 2 + .115), z - .001, metal, dark, .020)
    frame(rrect(.085, L + .05, .04, x, y), rrect(.048, L, .022, x, y), z, .007, metal, .002); prism(rrect(.050, L, .022, x, y), z + .0003, .0015, dark)
    t0, t1 = y - L / 2 + .10, y + L / 2 - .10
    for k in range(21):
        t = t0 + (t1 - t0) * k / 20; w = .062 if k % 5 == 0 else .036
        for s in (-1, 1): prism(box(w, .007, x + s * (.062 + w / 2), t), z + .0006, .001, ink)
    for t, q in (('0', 0), ('5', .5), ('10', 1)): label(t, .062, x - .165, t0 + (t1 - t0) * q, z + .0008, ink)
    label('VOLUME', .054, x, y - L / 2 - .085, z + .0008, ink)
def volume(metal, dark, accent, x=1.86, y=-.62, L=1.15, plate=True):
    z = .020 if plate else .004
    with Part('Volume', (x, y, 0), travel=L / 2 - .10):
        prism(rrect(.030, .10, .01, x, y), z, .03, dark); prism(rrect(.24, .21, .022, x, y), z + .008, .036, metal, .010, segs=3); prism(rrect(.215, .085, .015, x, y), z + .043, .050, metal, .014, segs=3)
        for s in (-1, 1):
            for k in range(3): prism(box(.20, .010, x, y + s * (.056 + k * .017)), z + .043, .008, dark, .002, segs=1)
        prism(box(.19, .013, x, y), z + .0925, .0025, accent)

def keys(items, y, face, ink, lamp, bed, z=0, w=.21, h=.125, size=.066):
    """Speed keys, each with its own small lamp."""
    for t, x in items:
        with Part('Speed' + t, (x, y, 0)): prism(rrect(w, h, .018, x, y), z + .004, .048, face, .012, segs=3); label({'33': '33', '45': '45', '78': '78'}[t], size, x, y - .004, z + .0525, ink)
        with Part('Led' + t, (x, y, 0)): cyl(.018, z, .012, lamp, x, y + h / 2 + .055, .006, 20)
def keybed(items, y, bed, z=0, w=.21, h=.125):
    for _, x in items: frame(rrect(w + .045, h + .045, .03, x, y), rrect(w + .008, h + .008, .02, x, y), z, .010, bed, .003); ring(.017, .028, z, .008, bed, x, y + h / 2 + .055, 24, .002)

def start(face, ink, txt='START\nSTOP', x=-1.93, y=-1.46, s=.40, h=.05, r=.035, body=None, size=.074, light=None):
    if body: frame(rrect(s + .09, s * .82 + .09, r + .02, x, y), rrect(s + .012, s * .82 + .012, r, x, y), 0, .018, body, .005)
    with Part('Start', (x, y, 0)):
        prism(rrect(s, s * .82, r, x, y), .006, h, face, .014, segs=3)
        if txt: label(txt, size, x, y, h + .0065, ink)
        if light: prism(rrect(s * .5, .022, .01, x, y - s * .24), h + .0055, .002, light)

def panel(w, h, x, y, z, m):
    """A flat glass whose picture is drawn by the app."""
    return prism(box(w, h, x, y), z, .001, m)
def screen(style, ink, w, h, x, y, z, m):
    with Part('Screen', (x, y, 0), style=style, ink=ink): panel(w, h, x, y, z, m)
def feet(m, zb, r=.24):
    for x in (-1, 1):
        for y in (-1, 1): at(lathe([(0, -1.05), (r - .02, -1.05), (r, -1.03), (r, zb - .05), (r - .05, zb), (0, zb)], m, 48), x * (W / 2 - .42), y * (D / 2 - .42))

def nameplate(m, ink, x, y, z, w=.86, t='vinyl deck', s=.085, h=.15): prism(rrect(w, h, .012, x, y), z, .010, m, .003, segs=1); label(t, s, x, y, z + .0105, ink)

# ---------- the turntables ----------
def retro():
    wood = tmat('walnut', 'walnut', .42, coat=.35); brass = tmat('brushed-brass', None, .24, 1, color=(.80, .55, .25), normal='brushed', scale=5, nstr=.35); brass2 = mat('brass', (.83, .60, .30), .18, 1); alu = mat('alu', (.80, .79, .77), .24, 1); rub = mat('rubber', (.018, .017, .016), .7); dark = mat('dark', (.02, .014, .01), .5); ink = mat('ink', (.022, .012, .006), .6); red = mat('red', (.55, .05, .02), .35); cream = mat('cream', (.95, .78, .48), .5, emit=.5); led = mat('led', (1, .42, .08), .4, emit=4); K = (('33', .86), ('45', 1.13), ('78', 1.40))
    with Part('Deck'):
        prism(rrect(W, D, .10), -.80, .80, wood, .05, segs=4); feet(dark, -.80)
        frame(rrect(W - .26, D - .26, .06), rrect(W - .32, D - .32, .04), .0005, .006, brass2, .002); ring(1.70, 1.76, 0, .012, brass2, *SP)
        for x in (-1, 1):
            for y in (-1, 1): screw(x * (W / 2 - .28), y * (D / 2 - .28), .0, brass2, dark, .045)
        at(prism(rrect(.98, .98, .30), 0, .02, brass, .008, segs=2), *PIVOT); armbase(alu, brass2, red, dark); slider(brass2, dark, ink, red, plate=brass)
        keybed(K, -1.62, brass2); hinges(brass2, dark); nameplate(brass, ink, -1.76, 1.63, 0, .62, s=.088, h=.14); cyl(.150, 0, .012, brass2, -1.93, -.98, .004, 64)
        for x in (-2.02, 1.78, 2.02): prism(rrect(.012, .012, .002, x, 0), 0, .001, brass2)
        with Front():
            prism(rrect(4.06, .50, .04, 0, -.42), 0, .014, brass, .006, segs=2); frame(rrect(3.98, .42, .03, 0, -.42), rrect(3.96, .40, .025, 0, -.42), .0138, .0016, ink)
            vu(-1.52, -.42, .014, cream, ink, red, dark); vu(-.76, -.42, .014, cream, ink, red, dark); label('VINYL DECK', .150, .42, -.385, .0145, ink, spacing=1.12); label('stereo record player', .070, .42, -.515, .0145, ink)
            jack(1.36, -.40, .014, alu, dark); label('phones', .050, 1.36, -.52, .0145, ink); ring(.030, .048, .014, .014, alu, 1.70, -.40, 32, .004); label('on', .050, 1.70, -.52, .0145, ink)
            for x in (-1.94, 1.94): screw(x, -.42, .013, brass2, dark, .026)
    with Front():
        vuneedle(1, -1.52, -.42, .014, ink, dark); vuneedle(2, -.76, -.42, .014, ink, dark)
        with Part('LedPlay', (1.70, -.40, 0)): cyl(.030, .014, .016, led, 1.70, -.40, .010, 24)
    with Part('Lamp', (-1.93, -.98, 0)): knob(-1.93, -.98, .012, .125, .115, brass2, brass2, dark)
    keys(K, -1.62, brass2, ink, led, brass2); volume(brass2, dark, red); armmoves(alu, brass2, red)
    platter(alu, rub, dots=brass2, rim=brass2, matring=mat('rubber2', (.03, .028, .027), .6)); start(brass, ink, body=brass2); arm(alu, brass2, mat('shell', (.03, .025, .02), .35), red, 'S', brass)

def classic():
    body = mat('silver', (.62, .63, .65), .34, 1); top = tmat('brushed-silver', None, .36, 1, color=(.66, .67, .69), normal='brushed', scale=4, nstr=.25); chrome = mat('chrome', (.86, .86, .87), .10, 1); blk = mat('black', (.012, .012, .013), .45); rub = mat('rubber', (.02, .02, .021), .75); ink = mat('ink', (.03, .03, .032), .5); red = mat('strobe', (1, .10, .03), .4, emit=4); white = mat('white', (.86, .86, .84), .4); green = mat('led', (.2, 1, .35), .4, emit=3); K = (('33', -1.42), ('45', -1.16))
    with Part('Deck'):
        prism(rrect(W, D, .07), -.42, .42, body, .035, segs=3); prism(rrect(W - .05, D - .05, .07), -.80, .385, rub, .01); feet(blk, -.80, .27); prism(rrect(W - .10, D - .10, .05), .0, .006, top, .002, segs=1); ring(1.69, 1.73, .004, .008, blk, *SP)
        armbase(body, blk, chrome, ink); slider(chrome, blk, ink, green, plate=body)
        keybed(K, -1.67, blk, .006); hinges(chrome, blk, .006); nameplate(body, ink, -1.80, 1.63, .006, .62, s=.088, h=.14); cyl(.175, .006, .012, blk, -1.93, -1.0, .004, 64)
        cyl(.105, .006, .012, blk, 1.02, -1.46, .004, 48); cyl(.24, .006, .010, blk, 1.98, 1.50, .004); at(lathe([(.17, .016), (.17, .06), (.155, .078), (.10, .078), (.085, .066), (.036, .066)], chrome, 64), 1.98, 1.50); cyl(.036, .016, .10, chrome, 1.98, 1.50, .012, 24)
        for x, y in ((-2.12, .70), (2.12, .70), (.45, -1.72)): screw(x, y, .005, chrome, blk, .034)
        with Front():
            for y in (-.045, -.375): prism(box(W - .16, .008, 0, y), 0, .0012, blk)
            label('VINYL DECK', .125, -1.52, -.20, .0008, ink, spacing=1.15); label('33  45', .070, -.62, -.205, .0008, ink); jack(1.62, -.21, 0, chrome, blk); label('phones', .056, 1.36, -.215, .0008, ink); ring(.024, .040, 0, .012, chrome, 1.95, -.21, 32, .004)
        with Front(-D / 2 + .03):
            for k in range(5): prism(rrect(W - .5, .022, .008, 0, -.49 - k * .058), 0, .012, blk, .004, segs=1)
    with Front():
        with Part('LedPlay', (1.95, -.21, 0)): cyl(.024, 0, .014, green, 1.95, -.21, .008, 24)
    with Part('Lamp', (-1.93, -1.0, 0)): cyl(.150, .018, .19, body, -1.93, -1.0, .02, 64); knob(-1.93, -1.0, .20, .128, .075, chrome, body, ink)
    with Part('LedLamp', (-1.93, -1.0, 0)): prism(rrect(.030, .085, .008, -1.778, -.945), .085, .075, red, .006)
    with Part('Needlelight', (1.02, -1.46, 0)): cyl(.075, .018, .15, chrome, 1.02, -1.46, .02, 40); cyl(.048, .166, .006, blk, 1.02, -1.46, .002, 32)
    keys(K, -1.67, body, ink, green, blk, .006); volume(chrome, blk, white); armmoves(chrome, blk, white)
    platter(tmat('plat', None, .22, 1, color=(.74, .75, .77)), rub, dots=chrome, matring=mat('rubber2', (.035, .035, .036), .65)); start(body, ink, body=blk); arm(chrome, blk, blk, white, 'S', body)

def transparent():
    ac = clear(mat('acrylic', (.80, .90, .95), .06, 0, coat=1), .22); edge = clear(mat('acrylic-edge', (.75, .93, 1), .12), .42); frost = clear(mat('frost', (.86, .92, .96), .35), .50); steel = mat('steel', (.80, .81, .83), .16, 1); brass = mat('brass', (.84, .60, .28), .2, 1); cop = mat('copper', (.80, .32, .14), .28, 1); pcb = mat('pcb', (.03, .10, .055), .45, coat=.4); gold = mat('gold', (.95, .66, .25), .25, 1); blk = mat('black', (.014, .014, .016), .4); ink = mat('ink', (.93, .96, .98), .5); led = mat('led', (1, .25, .08), .4, emit=4); blue = mat('sleeve', (.02, .09, .30), .35); red_ = mat('ribbon', (.50, .03, .02), .5); K = (('33', -1.40), ('45', -1.13))
    with Part('Deck'):
        prism(rrect(W, D, .06), -.10, .10, ac, .02, segs=2); prism(rrect(W, D, .06), -.80, .10, ac, .02, segs=2); frame(rrect(W, D, .06), rrect(W - .03, D - .03, .05), -.012, .013, edge)
        for x in (-1, 1):
            for y in (-1, 1): a = (x * (W / 2 - .28), y * (D / 2 - .28)); cyl(.09, -1.05, .27, steel, *a, .02, 32); cyl(.055, -.70, .60, brass, *a, .01, 24); cyl(.10, .0, .035, brass, *a, .012, 32)
        cyl(.98, -.69, .05, steel, *SP, .02, 128); cyl(.30, -.64, .55, steel, *SP, .02, 64); ring(.86, .98, -.64, .22, steel, *SP)
        for k in range(12):
            a = 2 * pi * k / 12; c = Vector((SP[0] + .62 * cos(a), SP[1] + .62 * sin(a), 0))
            for j in range(5): o = ring(.075, .115, -.62 + j * .045, .036, cop, 0, 0, 20, .010); o.data.transform(Matrix.Translation(c))
            cyl(.07, -.64, .27, blk, c.x, c.y, .01, 20)
        prism(rrect(1.05, 1.9, .03, 1.62, -.55), -.68, .03, pcb, .004)
        for k in range(11): t = -1.40 + k * .16; tube([(1.14, t, -.645), (1.45 + (k % 3) * .06, t, -.645), (1.60 + (k % 3) * .06, t + .10, -.645), (2.08, t + .10, -.645)], .008, gold, 4, 2)
        for x, y, w, h in ((1.42, .12, .30, .16), (1.86, -.05, .2, .34), (1.40, -1.18, .26, .26), (1.86, -1.05, .16, .16)): prism(rrect(w, h, .01, x, y), -.65, .06, blk, .006)
        for i, c in enumerate(((.75, .05, .04), (.9, .9, .88), (.05, .16, .55), (.02, .02, .02))): o = .035 * i; tube([(PIVOT[0] - .05 + o, PIVOT[1] - .1, -.14), (PIVOT[0] + .10 + o, PIVOT[1] - .42, -.45), (PIVOT[0] + .05 + o, PIVOT[1] - .75, -.60), (PIVOT[0] + .16 + o, .38, -.62)], .014, mat(f'wire{i}', c, .4), 8, 8)
        ring(1.70, 1.72, 0, .006, edge, *SP); armbase(steel, frost, brass, blk); slider(steel, blk, ink, led)
        label('vinyl deck', .088, -1.62, 1.66, .002, ink); keybed(K, -1.66, edge); hinges(steel, blk); cyl(.150, 0, .010, steel, -1.93, -.98, .003, 48)
        # power supply: ring transformer, capacitors, regulators on a heat sink, ribbon cable
        for k in range(40): a = 2 * pi * k / 40; o = ring(.10, .118, -.012, .024, cop, 0, 0, 20, .006); o.data.transform(Matrix.Scale(1.25, 4, (0, 1, 0))); o.data.transform(Matrix.Rotation(pi / 2, 4, 'X')); o.data.transform(Matrix.Translation((.20, 0, 0))); o.data.transform(Matrix.Rotation(a, 4, 'Z')); o.data.transform(Matrix.Translation((-1.86, 1.36, -.55)))
        for x, y, r, h in ((-2.02, -1.30, .085, .34), (-1.80, -1.38, .085, .34), (-1.58, -1.46, .065, .26), (-1.40, -1.50, .065, .26), (-2.04, -1.06, .05, .20)): cyl(r, -.69, h, blue, x, y, .012, 40); cyl(r * .82, -.69 + h, .003, steel, x, y, .001, 32); prism(box(r * .3, h * .9, 0, 0), 0, .001, ink).data.transform(Matrix.Translation((x, y - r - .001, -.69 + h / 2)) @ Matrix.Rotation(pi / 2, 4, 'X'))
        for k in range(9): prism(box(.018, .34, 1.30 + k * .055, .62), -.69, .26, blk, .002, segs=1)
        prism(rrect(.52, .34, .01, 1.52, .62), -.70, .03, blk)
        for k in range(10): tube([(-.20 + k * .022, -.92, -.60), (.10 + k * .022, -1.36, -.64), (.55 + k * .010, -1.55 + k * .018, -.63), (1.14, -1.44 + k * .022, -.63)], .0095, (red_, ink, blk)[k % 3] if k else red_, 6, 8)
        for x, y in ((1.18, -1.42), (2.06, -1.42), (1.18, .32), (2.06, .32)): cyl(.035, -.65, .012, gold, x, y, .004, 20)
        for k in range(14): prism(rrect(.05, .022, .004, 1.24 + (k % 7) * .12, -.55 - (k // 7) * .16), -.65, .018, (blk, ink)[k % 2])
        with Front(): label('VINYL DECK', .11, -1.62, -.05 - .33, .0008, ink, spacing=1.15); jack(1.82, -.38, 0, steel, blk)
    with Part('LedPlay', (0, 0, 0)):
        for x, y in ((1.60, -.18), (1.72, -.18)): prism(rrect(.05, .05, .008, x, y), -.65, .03, led, .004)
        ring(.90, .92, -.41, .012, led, *SP, 128, .002)
    with Part('Lamp', (-1.93, -.98, 0)): knob(-1.93, -.98, .010, .12, .11, steel, steel, blk)
    keys(K, -1.66, frost, blk, led, edge); volume(steel, blk, led, plate=False); armmoves(steel, brass, led)
    platter(clear(mat('platter-clear', (.82, .91, .95), .10, coat=1), .34), clear(mat('mat-clear', (.85, .92, .96), .30), .25), dots=steel); start(frost, blk, body=edge); arm(steel, blk, blk, brass, 'I', steel)

def cyberpunk():
    pl = tmat('plate', None, .42, .85, color=(.055, .058, .066), normal='brushed', scale=3, nstr=.3); dk = mat('dark', (.012, .013, .017), .4, .3); steel = mat('steel', (.42, .43, .47), .25, 1); cy = mat('cyan', (.02, .85, 1), .4, emit=5); mg = mat('magenta', (1, .03, .55), .4, emit=5); ye = mat('yellow', (.90, .62, .02), .45); blk = mat('black', (.01, .01, .012), .5); ink = mat('ink', (.62, .72, .76), .5); red = mat('wire', (.35, .02, .05), .5); K = (('33', -1.32), ('45', -1.05))
    c = .34; P = lambda w, d, c: [(-w/2 + c, -d/2), (w/2 - c, -d/2), (w/2, -d/2 + c), (w/2, d/2 - c), (w/2 - c, d/2), (-w/2 + c, d/2), (-w/2, d/2 - c), (-w/2, -d/2 + c)]
    with Part('Deck'):
        prism(P(W, D, c), -.46, .46, pl, .03, segs=1); prism(P(W - .03, D - .03, c), -.50, .05, cy); prism(P(W - .02, D - .02, c), -.86, .37, dk, .02, segs=1); feet(blk, -.86, .20)
        for x in (-1, 1): prism(box(.10, 1.5, x * (W / 2 + .02), .2), -.40, .30, steel, .02, segs=1); prism(box(.03, 1.1, x * (W / 2 + .06), .2), -.33, .16, mg, .006)
        ring(1.70, 1.80, 0, .010, dk, *SP, bev=.003); ring(1.735, 1.755, .009, .004, mg, *SP, bev=.001)
        for x0, y0, x1, y1 in ((-2.05, 1.70, -1.15, 1.70), (.92, -1.70, 1.60, -1.70), (2.10, .55, 2.10, 1.25)): bar(x0, y0, x1, y1, .022, 0, .006, cy)
        for k in range(9): prism([(-2.10 + k * .10, .98), (-2.055 + k * .10, .98), (-2.015 + k * .10, 1.06), (-2.06 + k * .10, 1.06)], 0, .002, ye).data.transform(Matrix.Translation((0, .44, 0)))
        for x, y in ((-1.85, -1.68), (1.85, 1.68), (2.08, -1.45), (-2.08, .75), (2.08, .38), (-2.08, -.62)): screw(x, y, 0, steel, blk, .045)
        for k in range(8): prism(rrect(.30, .030, .012, -1.93, -.40 + k * .065), 0, .003, blk)
        for i, (m, dx) in enumerate(((red, 0), (blk, .07), (dk, .14))): tube([(1.55 + dx, D / 2 - .02, -.22), (1.60 + dx, D / 2 + .22, -.30), (1.35 + dx * 2, D / 2 + .34, -.80), (.6 + dx, D / 2 + .42, -1.0)], .035, m, 10, 10)
        armbase(steel, dk, mg, blk); slider(steel, blk, ink, cy, plate=dk); label('NEO 23.5', .085, -1.66, 1.60, .001, ink, spacing=1.2)
        keybed(K, -1.62, steel); cyl(.155, 0, .014, steel, -1.93, -.95, .004, 8)
        # panel seams, vents and service prints
        for q in (((-2.2, .36), (-2.02, .20), (-2.02, -.30)), ((1.30, .52), (1.52, .30), (2.22, .30)), ((1.44, -1.46), (1.56, -1.34), (2.22, -1.34))):
            for a, c2 in zip(q, q[1:]): bar(*a, *c2, .010, 0, .0012, blk)
        label('SVC 04', .050, 1.98, .14, .001, ink); label('CAUTION  HOT', .045, -1.62, 1.33, .001, ye); label('REV C / 0912', .045, 1.93, -1.60, .001, ink)
        for k in range(16): prism(box(.010 if k % 3 else .020, .10, 1.66 + k * .026, -1.72), 0, .001, ink)
        with Front():
            prism(rrect(2.0, .30, .02, -.72, -.235), 0, .012, blk, .004, segs=1)
            for k in range(11): prism([(.52 + k * .085, -.37), (.555 + k * .085, -.37), (.615 + k * .085, -.10), (.58 + k * .085, -.10)], 0, .006, blk)
            for x in (-1.80, 1.62): screw(x, -.235, 0, steel, blk, .035)
            for k in range(3): cyl(.024, 0, .010, (mg, cy, ye)[k], 1.72, -.13 - k * .10, .004, 16)
        for x in (-1, 1):
            for k in range(6): prism(box(.012, .10, x * (W / 2 + .082), -.30 + k * .2), -.28, .10, blk)
    with Front(): screen('text', '#22e4ff', 1.92, .24, -.72, -.235, .013, blk)
    with Part('LedPlay', (0, 0, 0)): ring(1.775, 1.785, .009, .004, cy, *SP, 200, .001)
    with Part('Lamp', (-1.93, -.95, 0)): cyl(.12, .014, .05, dk, -1.93, -.95, .01, 6); knob(-1.93, -.95, .06, .085, .08, steel, dk, cy)
    keys(K, -1.62, dk, cy, mg, steel); volume(steel, blk, cy); armmoves(steel, dk, mg)
    platter(mat('plat', (.05, .053, .06), .28, .9), mat('mat', (.012, .012, .015), .6), dots=mg, rim=cy, matring=mat('matring', (.02, .15, .18), .5)); start(dk, cy, 'RUN', body=steel, size=.085, light=mg); arm(mat('carbon', (.035, .036, .04), .22, .4, coat=1), steel, blk, mg, 'I', dk)

def neon():
    gl = mat('gloss', (.011, .009, .018), .10, 0, coat=1); dk = mat('dark', (.02, .017, .032), .4); pk = mat('pink', (1, .04, .42), .4, emit=5); vi = mat('violet', (.38, .08, 1), .4, emit=5); chrome = mat('chrome', (.80, .78, .86), .08, 1); wh = mat('white', (.82, .80, .86), .3, coat=.5); ink = mat('ink', (.72, .62, .90), .5); K = (('33', -1.34), ('45', -1.07)); V = dict(x=1.86, y=-.45, L=1.05)
    with Part('Deck'):
        prism(rrect(W, D, .62), -.30, .30, gl, .06, segs=5); prism(rrect(W - .05, D - .05, .60), -.345, .05, pk); prism(rrect(W - .10, D - .10, .58), -.66, .32, gl, .04, segs=3); prism(rrect(W - .16, D - .16, .54), -.70, .05, vi); prism(rrect(W - .24, D - .24, .52), -.95, .26, gl, .03); feet(dk, -.95, .18)
        ring(1.70, 1.74, 0, .006, vi, *SP, bev=.002); ring(1.775, 1.785, 0, .004, pk, *SP, bev=.001); armbase(chrome, gl, pk, ink)
        for k in range(24): h = .05 + .11 * abs(sin(k * .9) * cos(k * .37)); prism(rrect(.018, h * 2, .008, 1.36 + k * .024, -1.50), 0, .004, pk if k % 3 else vi)
        slider(chrome, dk, ink, pk, **V); label('vinyl deck', .090, -1.48, 1.68, .001, ink); keybed(K, -1.62, chrome); hinges(chrome, dk); cyl(.150, 0, .012, chrome, -1.86, -.90, .004, 64)
        for k in range(5): ring(1.80 + k * .022, 1.804 + k * .022, 0, .0015, dk, *SP, 200, .0004)
        with Front(): prism(rrect(3.16, .22, .03, 0, -.15), 0, .008, dk, .003)
        for x in (-1, 1): prism(rrect(.02, .9, .008, x * (W / 2 - .10), .55), 0, .003, vi)
    with Front(): screen('bars', '#ff3d9a', 3.08, .17, 0, -.15, .009, dk)
    with Part('LedPlay', (0, 0, 0)): ring(1.715, 1.725, .006, .002, pk, *SP, 200, .0006)
    with Part('Lamp', (-1.86, -.90, 0)): knob(-1.86, -.90, .012, .118, .11, chrome, gl, pk)
    keys(K, -1.62, gl, ink, pk, chrome); volume(chrome, dk, pk, plate=False, **V); armmoves(chrome, gl, pk)
    platter(chrome, mat('mat', (.015, .012, .024), .35, coat=.5), rim=pk, matring=mat('matring', (.16, .03, .30), .4)); start(gl, pk, None, -1.80, -1.38, .36, .03, .146, body=vi, light=pk); arm(wh, chrome, gl, pk, 'I', chrome)

def field():
    body = mat('body', (.66, .665, .655), .50); lt = mat('light', (.80, .80, .785), .45); dk = mat('dark', (.028, .028, .030), .45); mid = mat('mid', (.22, .22, .225), .5); orr = mat('orange', (.93, .16, .015), .42); ink = mat('ink', (.045, .045, .047), .6); alu = mat('alu', (.76, .76, .77), .28, 1); scr = mat('screen', (.012, .013, .013), .12, coat=1); led = mat('led', (1, .30, .06), .4, emit=4)
    with Part('Deck'):
        prism(rrect(W, D, .14), -.52, .52, body, .03, segs=3); prism(rrect(W - .10, D - .10, .12), -.62, .12, dk); prism(rrect(W, D, .14), -.80, .19, body, .02, segs=2); feet(dk, -.80, .20); ring(1.69, 1.725, 0, .003, mid, *SP, bev=.001)
        prism(rrect(.96, 1.06, .045, 1.70, -1.18), 0, .003, dk); armbase(alu, lt, orr, mid, dial=False); prism(rrect(.96, .27, .03, 1.70, -.48), 0, .010, dk, .003)
        for j in range(3): ticks(2.02, -1.50 + j * .30, .0032, .098, .112, -135, 135, 11, lt, .005, 5, .012)
        for i in range(11):
            for j in range(7): cyl(.017, .0, .0012, dk, -2.12 + i * .058, 1.36 + j * .058, .0004, 10)
        label('vinyl deck', .085, -1.88, 1.21, .001, ink); prism(rrect(.05, .30, .02, -2.12, -.95), 0, .02, orr, .006)
        for t, x, y in (('volume', 2.02, -1.655), ('light', 2.02, -1.352), ('wear', 2.02, -1.052)): label(t, .042, x, y, .0034, lt)
        hinges(alu, dk); cyl(.13, 0, .010, dk, -2.02, .98, .003, 48)
        for x, y in ((-2.12, -1.72), (2.12, 1.72), (-2.12, 1.05 + .72)): screw(x, y, 0, alu, dk, .028)
        label('33 / 45 / 78 rpm', .055, -1.90, 1.09, .001, ink); prism(box(W - .3, .006, 0, 1.79), 0, .0008, mid)
        with Front():
            label('vinyl deck', .13, -1.72, -.25, .0008, ink); label('PS 33', .075, -1.10, -.262, .0008, orr)
            for k in range(26): prism(rrect(.022, .26, .010, -.62 + k * .058, -.26), 0, .002, dk)
            for x, t in ((1.24, 'line'), (1.52, 'phones'), (1.80, 'sync')): jack(x, -.21, 0, alu, dk, .056); label(t, .050, x, -.345, .0008, ink)
            prism(rrect(.14, .055, .025, 2.05, -.21), 0, .006, dk, .002); label('usb', .050, 2.05, -.345, .0008, ink)
        tube([(-W / 2 + .02, 1.35, -.2), (-W / 2 - .20, 1.28, -.2), (-W / 2 - .20, 1.02, -.2), (-W / 2 + .02, .95, -.2)], .045, orr, 14, 10)
    # keys and knobs
    F = (('Speed33', '33', 0, 0), ('Speed45', '45', 1, 0), ('Speed78', '78', 0, 1), ('Shuffle', None, 1, 1), ('Previous', None, 0, 2), ('Next', None, 1, 2))
    for n, t, i, j in F:
        x, y = 1.40 + i * .30, -1.50 + j * .30; face, on = (orr, lt) if n == 'Shuffle' else (lt, ink)
        with Part(n, (x, y, 0)):
            prism(rrect(.27, .27, .035, x, y), .004, .060, face, .014, segs=3); T = lambda q: [(x + a, y + b2) for a, b2 in q]; z = .0635
            if t: label(t, .092, x, y, z + .0005, on)
            elif n == 'Next': prism(T([(-.05, -.045), (.02, 0), (-.05, .045)]), z, .0015, on); prism(box(.014, .09, x + .036, y), z, .0015, on)
            elif n == 'Previous': prism(T([(.05, -.045), (.05, .045), (-.02, 0)]), z, .0015, on); prism(box(.014, .09, x - .036, y), z, .0015, on)
            else:
                for q in (-1, 1): bar(x - .06, y - q * .032, x - .02, y - q * .032, .012, z, .0015, on); bar(x - .022, y - q * .034, x + .022, y + q * .034, .012, z, .0015, on); bar(x + .02, y + q * .032, x + .05, y + q * .032, .012, z, .0015, on); prism(T([(.045, q * .032 - .022), (.075, q * .032), (.045, q * .032 + .022)]), z, .0015, on)
    for n, j, m in (('VolumeKnob', 0, orr), ('Lamp', 1, mid), ('Wear', 2, mid)):
        x, y = 2.02, -1.50 + j * .30
        with Part(n, (x, y, 0)): knob(x, y, .003, .086, .125, m, m, lt)
    with Part('Screen', (1.70, -.48, 0)): panel(.90, .21, 1.70, -.48, .0105, scr)
    bpy.data.objects['Screen']['style'] = 'text'; bpy.data.objects['Screen']['ink'] = '#ff6a21'
    with Part('LedPlay', (0, 0, 0)): cyl(.022, .0, .010, led, -1.60, -1.50, .004, 20)
    armmoves(alu, lt, orr, dial=False)
    platter(lt, mat('mat', (.70, .70, .69), .6), rim=orr, matring=mat('matring', (.60, .60, .59), .6)); start(orr, lt, None, -1.93, -1.50, .40, .06, .05, body=dk); arm(alu, dk, orr, lt, 'I', mid)

def jaipur():
    wood = tmat('rosewood', 'rosewood', .36, coat=.5); brass = mat('brass', (.86, .60, .26), .20, 1); br2 = tmat('brushed-brass', None, .28, 1, color=(.80, .54, .22), normal='brushed', scale=5, nstr=.3); em = mat('enamel', (.008, .115, .085), .18, coat=1); pk = mat('pink', (.60, .10, .10), .3, coat=1); dark = mat('dark', (.02, .008, .006), .5); felt = mat('felt', (.095, .010, .016), .9); lamp = mat('lamp', (1, .40, .06), .4, emit=4); K = (('33', .95), ('45', 1.22)); V = dict(x=1.84, y=-.80, L=.95)
    def lotus(x, y, r, n=8, m=brass, core=pk):
        for k in range(n):
            a = 2 * pi * k / n; L = [(0, 0), (.17, .30), (.21, .55), (.12, .82), (0, 1), (-.12, .82), (-.21, .55), (-.17, .30)]
            prism([(x + r * (p * cos(a) - q * sin(a)), y + r * (p * sin(a) + q * cos(a))) for p, q in L], 0, .010, m, .003, segs=1)
        cyl(r * .27, 0, .022, core, x, y, .008, 32)
    with Part('Deck'):
        prism(rrect(W, D, .08), -.80, .80, wood, .05, segs=4); feet(brass, -.80, .22)
        for g, w in ((.20, .022), (.42, .010)): frame(rrect(W - g, D - g, .05), rrect(W - g - w * 2, D - g - w * 2, .04), .0004, .005, brass, .001)
        # jali band between the two lines
        a = .155; n = 26; X = W / 2 - a; Y = D / 2 - a
        for s in (-1, 1):
            for k in range(n):
                t = -X + .06 + (2 * X - .12) * (k + .5) / n; h = (X - .06) / n * .92; prism([(t - h, s * Y), (t, s * Y - .032), (t + h, s * Y), (t, s * Y + .032)], 0, .004, brass)
            for k in range(21): t = -Y + .06 + (2 * Y - .12) * (k + .5) / 21; h = (Y - .06) / 21 * .92; prism([(s * X, t - h), (s * X + .032, t), (s * X, t + h), (s * X - .032, t)], 0, .004, brass)
        for k in range(48):
            q = 2 * pi * k / 48; cx, cy = SP[0] + 1.74 * cos(q), SP[1] + 1.74 * sin(q)
            if abs(cy) < D / 2 - .30 and cx > -W / 2 + .30 and math.hypot(cx - PIVOT[0], cy - PIVOT[1]) > .55: cyl(.018, 0, .012, brass, cx, cy, .005, 12)
        for x, y in ((-1.78, 1.38), (1.72, .42)): lotus(x, y, .21)
        at(prism(rrect(.98, .98, .46), 0, .012, em, .005, segs=1), *PIVOT); armbase(brass, em, pk, dark); slider(brass, dark, brass, pk, **V)
        for x, t in ((.95, '३३'), (1.22, '४५')): label(t, .080, x, -1.40, .001, brass, font=HERE + '/nagari.ttf')
        keybed(K, -1.58, brass); hinges(brass, dark); cyl(.155, 0, .012, brass, -1.90, -.92, .004, 64)
        # quarter fans in the corners
        for sx in (-1, 1):
            for sy in (-1, 1):
                X0, Y0 = sx * (W / 2 - .30), sy * (D / 2 - .30)
                for k in range(5): a = pi / 2 * k / 4; u = Vector((-sx * cos(a), -sy * sin(a))); v = Vector((-u.y, u.x)); q = [u * p + v * w for p, w in ((.045, 0), (.09, .020), (.135, .014), (.17, 0), (.135, -.014), (.09, -.020))]; prism([(X0 + p.x, Y0 + p.y) for p in q], 0, .006, brass, .002, segs=1)
                cyl(.024, 0, .012, pk, X0, Y0, .005, 20)
        # a row of cusped windows on the front
        def arch(x, y, w, h, k=0): 
            side = []
            for i2 in range(31): t = i2 / 30; side.append((w / 2 * (1 - t ** 2.2) + (.018 * abs(sin(3.5 * pi * t)) - .010) * (1 if 0 < t < 1 else 0) * (w / .34), h * (.45 + .55 * t ** .85)))
            pts = [(x - w / 2, y), (x + w / 2, y)] + [(x + a, y + c2) for a, c2 in side[:-1]] + [(x, y + h)] + [(x - a, y + c2) for a, c2 in side[:-1][::-1]]; return pts
        with Front():
            for y in (-.10, -.70): prism(box(W - .20, .022, 0, y), 0, .010, brass, .003)
            for k in range(11):
                x = -1.90 + k * .38; prism(rrect(.345, .52, .01, x, -.40), 0, .004, br2, .001); prism(arch(x, -.64, .27, .46), .004, .004, dark); prism(arch(x, -.635, .235, .41), .008, .002, em)
                if k % 2: prism(rrect(.012, .22, .004, x, -.52), .010, .002, brass); cyl(.026, .010, .006, pk, x, -.38, .003, 20)
                else:
                    for q in range(6): a = 2 * pi * q / 6 + pi / 6; prism(disc(.021, x + .042 * cos(a), -.47 + .042 * sin(a), 16), .010, .003, brass, .001)
                    cyl(.020, .010, .006, pk, x, -.47, .003, 20)
    with Part('LedPlay', (0, 0, 0)): cyl(.022, 0, .014, lamp, -1.46, -1.50, .006, 20)
    with Part('Lamp', (-1.90, -.92, 0)): knob(-1.90, -.92, .012, .122, .11, brass, br2, em)
    keys(K, -1.58, brass, dark, lamp, brass); volume(brass, dark, pk, **V); armmoves(brass, em, pk)
    platter(brass, felt, dots=em, rim=dark, matring=mat('feltring', (.42, .27, .09), .5, .6)); start(em, brass, None, body=brass, r=.05)
    with Part('StartMark', (0, 0, 0)): lotus(-1.93, -1.46, .11, 8, brass, brass)
    bpy.data.objects['StartMark'].location.z = .056; arm(brass, em, dark, pk, 'S', br2)

def record():
    v = mat('vinyl', (.012, .012, .013), .25); lb = mat('label', (.7, .7, .7), .6); hole = mat('hole', (.01, .01, .01), .5)
    with Part('Vinyl') as p:
        lathe([(.504, .0215), (.52, .0195), (.60, .0190), (1.46, .0190), (1.475, .0225), (1.490, .0215), (1.5, .0125), (1.490, .003), (1.475, .001), (0.5, .001)], v, 192, 60)
    with Part('Label'): lathe([(.036, .0205), (.30, .0212), (.497, .0212), (.502, .0205)], lb, 128)
    o = bpy.data.objects['Vinyl'].data; uv = o.uv_layers[0]
    for f in o.polygons:                                # polar: u runs along the groove, v from the spindle to the rim
        an = [math.atan2(o.vertices[o.loops[l].vertex_index].co.y, o.vertices[o.loops[l].vertex_index].co.x) / (2 * pi) % 1 for l in f.loop_indices]; hi = max(an)
        for l, a in zip(f.loop_indices, an): c = o.vertices[o.loops[l].vertex_index].co; uv.data[l].uv = (a + 1 if hi - a > .5 else a, math.hypot(c.x, c.y) / 1.5)
    flat = o.uv_layers.new(name='Flat')
    for l in o.loops: c = o.vertices[l.vertex_index].co; flat.data[l.index].uv = (.5 + c.x / 3, .5 + c.y / 3)
    o = bpy.data.objects['Label'].data
    for l in o.loops: c = o.vertices[l.vertex_index].co; o.uv_layers[0].data[l.index].uv = (.5 + c.x / 1.004, .5 + c.y / 1.004)

# ---------- output ----------
def shadows(name, px=1024):
    """Bakes how much each spot is shaded by its surroundings into a picture the web page multiplies in."""
    s = bpy.context.scene; s.cycles.samples = 48; o = bpy.data.objects['Deck']; me = o.data; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    uv = me.uv_layers.new(name='AO'); me.uv_layers.active = uv; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=.002, area_weight=.6); bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new('ao', px, px); im.colorspace_settings.name = 'Non-Color'
    for m in me.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n; n.name = 'AOT'
    w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = 1.2; hidden = [q for q in bpy.context.scene.objects if q.name.split('.')[0] in ('Arm', 'Lift', 'Volume', 'Lever')]
    for q in hidden: q.hide_render = True
    bpy.ops.object.bake(type='AO', margin=3)
    for q in hidden: q.hide_render = False
    im.filepath_raw = f'{HERE}/out/{name}-ao.png'; im.file_format = 'PNG'; im.save()
    for m in me.materials: m.node_tree.nodes.remove(m.node_tree.nodes['AOT'])
    me.uv_layers.active = me.uv_layers[0]

def portrait(name, px=640):
    """A studio picture of the finished turntable."""
    s = bpy.context.scene; s.cycles.samples = 64; s.render.resolution_x, s.render.resolution_y = px, int(px * .72); s.cycles.use_denoising = True
    studio(1.5); cam = s.camera; cam.data.type = 'PERSP'; cam.data.lens = 70; cam.location = (1.2, -9.6, 8.6); cam.rotation_euler = (Vector((0, -.05, -.25)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    render(name)

if __name__ == '__main__':
    name, *flags = sys.argv[sys.argv.index('--') + 1:]; os.makedirs(HERE + '/out', exist_ok=True); reset(640, 4, 460); globals()[name]()
    if name != 'record' and 'noao' not in flags: shadows(name)
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.context.scene.objects: o.select_set(o.type == 'MESH')
    bpy.ops.export_scene.gltf(filepath=f'{HERE}/out/{name}.glb', export_format='GLB', use_selection=True, export_image_format='JPEG', export_image_quality=82, export_yup=True, export_apply=True, export_animations=False, export_materials='EXPORT', export_extras=True)
    print('Saved', name, sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH'))
    if name != 'record' and 'nopic' not in flags:
        bpy.data.objects['Arm'].rotation_euler.z = radians(-24)
        record()
        for n in ('Vinyl', 'Label'): bpy.data.objects[n].location = (*SP, .208)
        portrait(name)
