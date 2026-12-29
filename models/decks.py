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
    def __init__(s, name, origin=(0, 0, 0), parent=None): s.name, s.origin, s.parent = name, Vector(origin), parent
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
        q['part'] = s.name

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
        cyl(.036, .2, .125, metal, x, y, .02, 24)

def arm(metal, body, shell, accent, shape='S', weight=None):
    weight = weight or metal; px, py = PIVOT; o = (px, py, TUBE)
    hx, hy = .38 * sin(OFF), -ARM + .38 * cos(OFF)                      # where tube and headshell meet
    with Part('Arm', o):
        P = lambda x, y, z=TUBE: (px + x, py + y, z)
        if shape == 'S': tube([P(0, .12), P(0, -.62), P(.035, -1.05), P(.165, -1.52), P(hx + .02, hy + .05)], .034, metal, 20, 14)
        else: rod(P(0, .12), P(hx, hy), .036, metal, 28)
        rod(P(0, .08), P(0, .30), .030, metal); rod(P(0, .22), P(0, .52), .150, weight, 48); rod(P(0, .185), P(0, .225), .135, accent, 48); rod(P(0, .52), P(0, .535), .06, body, 32)
        rod(P(-.17, 0), P(.17, 0), .026, metal); knurl(.085, TUBE - .10, .20, body, px, py, 24, .006); cyl(.05, TUBE + .10, .03, metal, px, py, .01, 32)
        d = Vector((-sin(OFF), -cos(OFF), 0)); n = Vector((cos(OFF), -sin(OFF), 0)); c = Vector(P(hx, hy)); tip = Vector(P(0, -ARM, 0))
        rod(c - d * .07, c + d * .05, .055, metal, 32); rod(c + d * .012, c + d * .024, .058, body, 32)
        def slab(a, b, w0, w1, z, h, m, bev=.008):
            pa, pb = c + d * a, c + d * b; q = [pa + n * w0, pb + n * w1, pb - n * w1, pa - n * w0]; return prism([(v.x, v.y) for v in q][::-1], z, h, m, bev, segs=2)
        slab(.04, .47, .062, .085, TUBE - .035, .028, shell); slab(.20, .43, .062, .070, TUBE - .125, .092, body); slab(.26, .455, .050, .036, TUBE - .185, .062, accent)
        for s in (-1, 1):
            for t in (.24, .36): v = c + d * t + n * s * .05; cyl(.013, TUBE - .008, .008, metal, v.x, v.y, .003, 12)
        lift = c + d * .43 + n * .085; e = lift + n * .16 + d * .03; tube([(*lift.xy, TUBE - .02), ((lift.x + e.x) / 2, (lift.y + e.y) / 2, TUBE - .02), (*e.xy, TUBE + .035)], .010, metal, 8, 4)
        rod((tip.x, tip.y, .235), (tip.x - d.x * .055, tip.y - d.y * .055, TUBE - .18), .0035, metal, 8, .008)

def armbase(metal, body, accent, lever=True):
    px, py = PIVOT
    cyl(.43, 0, .055, metal, px, py, .015, 96); cyl(.36, .055, .03, body, px, py, .01, 96); cyl(.16, .08, .20, metal, px, py, .015, 48)
    for s in (-1, 1): prism(rrect(.05, .15, .02), .25, .27, metal, .012, segs=2).data.transform(Matrix.Translation((px + s * .195, py, 0)))
    prism(rrect(.44, .15, .03), .23, .05, metal, .012, segs=2).data.transform(Matrix.Translation((px, py, 0)))
    knurl(.085, .055, .10, metal, px + .30, py + .16, 26, .006); cyl(.055, .155, .008, accent, px + .30, py + .16, .003, 32)
    # rest clip, on the line of the arm when it is parked
    a = radians(265.5); q = (px + cos(a) * 1.02, py + sin(a) * 1.02); cyl(.055, 0, TUBE - .10, body, *q, .01, 24)
    prism(rrect(.17, .07, .02), TUBE - .10, .055, body, .008, segs=2).data.transform(Matrix.Translation((*q, 0)))
    for s in (-1, 1): prism(rrect(.028, .07, .012), TUBE - .05, .075, body, .006, segs=2).data.transform(Matrix.Translation((q[0] + s * .062, q[1], 0)))
    if lever: cyl(.045, 0, .16, metal, px + .34, py - .30, .01, 24); rod((px + .34, py - .30, .13), (px + .52, py - .52, .20), .016, metal, 12); rod((px + .50, py - .495, .192), (px + .545, py - .55, .21), .026, accent, 16)

def slider(metal, dark, ink, accent, x=1.86, y=-.62, L=1.15, plate=None):
    if plate: prism(rrect(.36, L + .22, .03, x, y), 0, .018, plate, .006, segs=2)
    z = .018 if plate else 0
    prism(rrect(.045, L, .02, x, y), z + .0005, .002, dark)
    for k in range(17): t = y - L / 2 + .06 + (L - .12) * k / 16; prism(box(.075 if k % 4 == 0 else .045, .007, x - .11, t), z + .0008, .001, ink)
    label('+', .07, x + .11, y - L / 2 + .06, z + .001, ink); label('-', .07, x + .11, y + L / 2 - .06, z + .001, ink); label('0', .055, x + .11, y, z + .001, ink)
    prism(rrect(.20, .17, .02, x, y), z + .012, .075, metal, .016, segs=3); prism(box(.17, .010, x, y), z + .086, .002, accent)

def start(face, ink, txt='START\nSTOP', x=-1.93, y=-1.46, s=.40, h=.05, r=.035, body=None, size=.058, light=None):
    if body: prism(rrect(s + .05, s * .82 + .05, r + .01, x, y), 0, .012, body, .004, segs=1)
    with Part('Start', (x, y, 0)):
        prism(rrect(s, s * .82, r, x, y), .006, h, face, .014, segs=3)
        if txt: label(txt, size, x, y, h + .0065, ink)
        if light: prism(rrect(s * .5, .022, .01, x, y - s * .24), h + .0055, .002, light)

def feet(m, zb, r=.24):
    for x in (-1, 1):
        for y in (-1, 1): at(lathe([(0, -1.05), (r - .02, -1.05), (r, -1.03), (r, zb - .05), (r - .05, zb), (0, zb)], m, 48), x * (W / 2 - .42), y * (D / 2 - .42))

def nameplate(m, ink, x, y, z, w=.86, t='vinyl deck', s=.085, h=.15): prism(rrect(w, h, .012, x, y), z, .010, m, .003, segs=1); label(t, s, x, y, z + .0105, ink)

# ---------- the turntables ----------
def retro():
    wood = tmat('walnut', 'walnut', .42, coat=.35); brass = tmat('brushed-brass', None, .24, 1, color=(.80, .55, .25), normal='brushed', scale=5, nstr=.35); brass2 = mat('brass', (.83, .60, .30), .18, 1); alu = mat('alu', (.80, .79, .77), .24, 1); rub = mat('rubber', (.018, .017, .016), .7); dark = mat('dark', (.02, .014, .01), .5); ink = mat('ink', (.05, .03, .015), .6); red = mat('red', (.55, .05, .02), .35)
    with Part('Deck'):
        prism(rrect(W, D, .10), -.80, .80, wood, .05, segs=4); feet(dark, -.80)
        frame(rrect(W - .26, D - .26, .06), rrect(W - .32, D - .32, .04), .0005, .006, brass2, .002); ring(1.70, 1.76, 0, .012, brass2, *SP)
        for x in (-1, 1):
            for y in (-1, 1): screw(x * (W / 2 - .28), y * (D / 2 - .28), .0, brass2, dark, .045)
        at(prism(rrect(.98, .98, .30), 0, .02, brass, .008, segs=2), *PIVOT); armbase(alu, brass2, red); slider(brass2, dark, ink, red, plate=brass)
        for i, t in enumerate(('33', '45', '78')): knurl(.075, 0, .07, brass2, .88 + i * .24, -1.60, 22, .006); label(t, .055, .88 + i * .24, -1.45, .001, brass2)
        knurl(.125, 0, .10, brass2, -1.93, -1.02, 34, .007); prism(box(.014, .10, -1.93, -.97), .1005, .002, dark); nameplate(brass, ink, -1.66, 1.62, 0, .72)
    platter(alu, rub, rim=brass2, matring=mat('rubber2', (.03, .028, .027), .6)); start(brass, ink, body=brass2); arm(alu, brass2, mat('shell', (.03, .025, .02), .35), red, 'S', brass)

def classic():
    body = mat('silver', (.62, .63, .65), .34, 1); top = tmat('brushed-silver', None, .36, 1, color=(.66, .67, .69), normal='brushed', scale=4, nstr=.25); chrome = mat('chrome', (.86, .86, .87), .10, 1); blk = mat('black', (.012, .012, .013), .45); rub = mat('rubber', (.02, .02, .021), .75); ink = mat('ink', (.03, .03, .032), .5); red = mat('strobe', (1, .10, .03), .4, emit=4); white = mat('white', (.86, .86, .84), .4); green = mat('led', (.2, 1, .35), .4, emit=3)
    with Part('Deck'):
        prism(rrect(W, D, .07), -.42, .42, body, .035, segs=3); prism(rrect(W - .05, D - .05, .07), -.80, .385, rub, .01); feet(blk, -.80, .27); prism(rrect(W - .10, D - .10, .05), .0, .006, top, .002, segs=1); ring(1.69, 1.73, .004, .008, blk, *SP)
        armbase(body, blk, chrome); slider(chrome, blk, ink, green, plate=body)
        for i, t in enumerate(('33', '45')): prism(rrect(.20, .10, .012, -1.42 + i * .23, -1.70), .006, .03, body, .008, segs=2); label(t, .052, -1.42 + i * .23, -1.70, .0365, ink)
        cyl(.15, 0, .20, body, -1.93, -1.02, .02, 48); knurl(.135, .19, .05, chrome, -1.93, -1.02, 40, .005); prism(rrect(.10, .055, .01), .07, .05, red, .004).data.transform(Matrix.Translation((-1.80, -.97, 0)))
        cyl(.07, 0, .16, chrome, 1.0, -1.42, .02, 32); cyl(.22, .0, .012, blk, 1.98, 1.50, .004); cyl(.16, .012, .06, chrome, 1.98, 1.50, .02, 48); cyl(.036, .07, .05, chrome, 1.98, 1.50, .01, 24); nameplate(body, ink, -1.72, 1.62, .006, .66, s=.075, h=.13)
    platter(tmat('plat', None, .22, 1, color=(.74, .75, .77)), rub, dots=chrome, matring=mat('rubber2', (.035, .035, .036), .65)); start(body, ink, body=blk); arm(chrome, blk, blk, white, 'S', body)

def transparent():
    ac = clear(mat('acrylic', (.80, .90, .95), .06, 0, coat=1), .22); edge = clear(mat('acrylic-edge', (.75, .93, 1), .12), .42); frost = clear(mat('frost', (.86, .92, .96), .35), .50); steel = mat('steel', (.80, .81, .83), .16, 1); brass = mat('brass', (.84, .60, .28), .2, 1); cop = mat('copper', (.80, .32, .14), .28, 1); pcb = mat('pcb', (.03, .10, .055), .45, coat=.4); gold = mat('gold', (.95, .66, .25), .25, 1); blk = mat('black', (.014, .014, .016), .4); ink = mat('ink', (.93, .96, .98), .5); led = mat('led', (1, .25, .08), .4, emit=4)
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
        ring(1.70, 1.72, 0, .006, edge, *SP); armbase(steel, frost, brass); slider(steel, blk, ink, led)
        prism(rrect(.9, .022, .01, -1.55, -1.78), 0, .004, led); label('vinyl deck', .085, -1.72, 1.62, .002, ink)
        for i, t in enumerate(('33', '45')): cyl(.055, 0, .035, steel, -1.42 + i * .24, -1.62, .01, 32); label(t, .05, -1.42 + i * .24, -1.51, .001, ink)
    platter(clear(mat('platter-clear', (.82, .91, .95), .10, coat=1), .34), clear(mat('mat-clear', (.85, .92, .96), .30), .25), dots=steel); start(frost, blk, body=edge); arm(steel, blk, blk, brass, 'I', steel)

def cyberpunk():
    pl = tmat('plate', None, .42, .85, color=(.055, .058, .066), normal='brushed', scale=3, nstr=.3); dk = mat('dark', (.012, .013, .017), .4, .3); steel = mat('steel', (.42, .43, .47), .25, 1); cy = mat('cyan', (.02, .85, 1), .4, emit=5); mg = mat('magenta', (1, .03, .55), .4, emit=5); ye = mat('yellow', (.90, .62, .02), .45); blk = mat('black', (.01, .01, .012), .5); ink = mat('ink', (.62, .72, .76), .5); red = mat('wire', (.35, .02, .05), .5)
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
        armbase(steel, dk, mg); slider(steel, blk, ink, cy, plate=dk); label('NEO 23.5', .10, -1.66, 1.58, .001, ink, spacing=1.2)
        for i, t in enumerate(('33', '45')): prism(P(.22, .12, .03), 0, .03, dk, .006, segs=1).data.transform(Matrix.Translation((-1.38 + i * .26, -1.68, 0))); label(t, .055, -1.38 + i * .26, -1.68, .0305, cy)
    platter(mat('plat', (.05, .053, .06), .28, .9), mat('mat', (.012, .012, .015), .6), dots=mg, rim=cy, matring=mat('matring', (.02, .15, .18), .5)); start(dk, cy, 'RUN', body=steel, size=.085, light=mg); arm(mat('carbon', (.035, .036, .04), .22, .4, coat=1), steel, blk, mg, 'I', dk)

def neon():
    gl = mat('gloss', (.011, .009, .018), .10, 0, coat=1); dk = mat('dark', (.02, .017, .032), .4); pk = mat('pink', (1, .04, .42), .4, emit=5); vi = mat('violet', (.38, .08, 1), .4, emit=5); chrome = mat('chrome', (.80, .78, .86), .08, 1); wh = mat('white', (.82, .80, .86), .3, coat=.5); ink = mat('ink', (.72, .62, .90), .5)
    with Part('Deck'):
        prism(rrect(W, D, .62), -.30, .30, gl, .06, segs=5); prism(rrect(W - .05, D - .05, .60), -.345, .05, pk); prism(rrect(W - .10, D - .10, .58), -.66, .32, gl, .04, segs=3); prism(rrect(W - .16, D - .16, .54), -.70, .05, vi); prism(rrect(W - .24, D - .24, .52), -.95, .26, gl, .03); feet(dk, -.95, .18)
        ring(1.70, 1.74, 0, .006, vi, *SP, bev=.002); ring(1.775, 1.785, 0, .004, pk, *SP, bev=.001); armbase(chrome, gl, pk)
        for k in range(24): h = .05 + .11 * abs(sin(k * .9) * cos(k * .37)); prism(rrect(.018, h * 2, .008, 1.36 + k * .024, -1.50), 0, .004, pk if k % 3 else vi)
        x, y = 1.86, -.45; prism(rrect(.05, 1.0, .025, x, y), 0, .003, dk); prism(rrect(.014, .46, .006, x, y - .24), .003, .002, vi); cyl(.10, 0, .06, chrome, x, y, .025, 48); label('vinyl deck', .085, -1.50, 1.60, .001, ink)
        for i, t in enumerate(('33', '45')): label(t, .075, -1.36 + i * .24, -1.60, .001, ink); prism(rrect(.10, .012, .005, -1.36 + i * .24, -1.67), 0, .002, vi if i else pk)
    platter(chrome, mat('mat', (.015, .012, .024), .35, coat=.5), rim=pk, matring=mat('matring', (.16, .03, .30), .4)); start(gl, pk, None, -1.80, -1.38, .36, .03, .146, body=vi, light=pk); arm(wh, chrome, gl, pk, 'I', chrome)

def field():
    body = mat('body', (.66, .665, .655), .50); lt = mat('light', (.80, .80, .785), .45); dk = mat('dark', (.028, .028, .030), .45); mid = mat('mid', (.22, .22, .225), .5); orr = mat('orange', (.93, .16, .015), .42); ink = mat('ink', (.045, .045, .047), .6); alu = mat('alu', (.76, .76, .77), .28, 1); scr = mat('screen', (.012, .013, .013), .12, coat=1); led = mat('led', (1, .30, .06), .4, emit=4)
    with Part('Deck'):
        prism(rrect(W, D, .14), -.52, .52, body, .03, segs=3); prism(rrect(W - .10, D - .10, .12), -.62, .12, dk); prism(rrect(W, D, .14), -.80, .19, body, .02, segs=2); feet(dk, -.80, .20); ring(1.69, 1.725, 0, .003, mid, *SP, bev=.001)
        prism(rrect(.92, 1.02, .03, 1.70, -1.18), 0, .003, dk); armbase(alu, lt, orr)
        for i in range(2):
            for j in range(3): prism(rrect(.27, .27, .035, 1.40 + i * .30 + .0, -1.50 + j * .30), .002, .055, lt if (i, j) != (1, 0) else orr, .014, segs=3)
        for j, (t, m) in enumerate((('33', ink), ('45', ink), ('', ink))): label(t, .07, 1.40, -1.50 + j * .30, .0575, m)
        for j in range(3): knurl(.085, .002, .12, mid if j else orr, 2.02, -1.50 + j * .30, 30, .004); prism(box(.012, .07, 2.02, -1.465 + j * .30), .1225, .002, lt)
        prism(rrect(.92, .24, .02, 1.70, -.48), 0, .010, scr, .003); label('33.3 rpm', .085, 1.52, -.48, .0105, led); prism(rrect(.20, .05, .01, 2.0, -.48), .0102, .001, led)
        for i in range(11):
            for j in range(7): cyl(.017, .0, .0012, dk, -2.12 + i * .058, 1.36 + j * .058, .0004, 10)
        label('vinyl deck', .10, -1.88, 1.20, .001, ink); prism(rrect(.05, .30, .02, -2.12, -.95), 0, .02, orr, .006)
    platter(lt, mat('mat', (.70, .70, .69), .6), rim=orr, matring=mat('matring', (.60, .60, .59), .6)); start(orr, lt, None, -1.93, -1.50, .40, .06, .05, body=dk); arm(alu, dk, orr, lt, 'I', mid)

def jaipur():
    wood = tmat('rosewood', 'rosewood', .36, coat=.5); brass = mat('brass', (.86, .60, .26), .20, 1); br2 = tmat('brushed-brass', None, .28, 1, color=(.80, .54, .22), normal='brushed', scale=5, nstr=.3); em = mat('enamel', (.008, .115, .085), .18, coat=1); pk = mat('pink', (.60, .10, .10), .3, coat=1); dark = mat('dark', (.02, .008, .006), .5); felt = mat('felt', (.095, .010, .016), .9); ivory = mat('ivory', (.80, .73, .60), .45)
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
        at(prism(rrect(.98, .98, .46), 0, .012, em, .005, segs=1), *PIVOT); armbase(brass, em, pk); slider(brass, dark, brass, pk, x=1.84, y=-.80, L=.95)
        for i, t in enumerate(('३३', '४५')): knurl(.075, 0, .07, brass, .95 + i * .26, -1.52, 22, .006); label(t, .075, .95 + i * .26, -1.37, .001, brass, font=HERE + '/nagari.ttf')
    platter(brass, felt, rim=dark, matring=mat('feltring', (.42, .27, .09), .5, .6)); start(em, brass, None, body=brass, r=.05)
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
def shadows(name, px=768):
    """Bakes how much each spot is shaded by its surroundings into a picture the web page multiplies in."""
    s = bpy.context.scene; s.cycles.samples = 48; o = bpy.data.objects['Deck']; me = o.data; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    uv = me.uv_layers.new(name='AO'); me.uv_layers.active = uv; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=radians(60), island_margin=.002, area_weight=.6); bpy.ops.object.mode_set(mode='OBJECT')
    im = bpy.data.images.new('ao', px, px); im.colorspace_settings.name = 'Non-Color'
    for m in me.materials: n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n; n.name = 'AOT'
    w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = 1.2; bpy.data.objects['Arm'].hide_render = True
    bpy.ops.object.bake(type='AO', margin=3); bpy.data.objects['Arm'].hide_render = False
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
    bpy.ops.export_scene.gltf(filepath=f'{HERE}/out/{name}.glb', export_format='GLB', use_selection=True, export_image_format='JPEG', export_image_quality=82, export_yup=True, export_apply=True, export_animations=False, export_materials='EXPORT')
    print('Saved', name, sum(len(o.data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH'))
    if name != 'record' and 'nopic' not in flags:
        bpy.data.objects['Arm'].rotation_euler.z = radians(-24)
        record()
        for n in ('Vinyl', 'Label'): bpy.data.objects[n].location = (*SP, .208)
        portrait(name)
