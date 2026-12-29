"""Surface pictures for the turntables: woods, brushed metal, wear, and the splatter and galaxy pressings."""
import sys, os, math; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, numpy as np
from kit import *
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tex')
rng = np.random.default_rng(7)

def save(name, a):
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=a.shape[2] == 4); im.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32); px[..., :a.shape[2]] = a; im.pixels.foreach_set(px[::-1].ravel()); im.filepath_raw = os.path.join(OUT, name + '.png'); im.file_format = 'PNG'; im.save()

def paint(name, w, h, build, samples=16):
    """Renders a flat, unlit shader."""
    s = reset(w, 2, h, samples); s.view_settings.view_transform = 'Standard'; s.view_settings.look = 'None'; s.cycles.use_denoising = False; s.render.film_transparent = False
    s.cycles.device = 'CPU'
    m = bpy.data.materials.new('p'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0])
    nt.links.new(build(nt), e.inputs[0]); a = h / w
    prism(box(2.2, 2.2), 0, .01, m); s.render.filepath = os.path.join(OUT, name + '.png'); s.render.image_settings.color_mode = 'RGB'; bpy.ops.render.render(write_still=True); print('Saved', name)

def ramp(nt, src, stops):
    r = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(src, r.inputs[0]); e = r.color_ramp.elements
    e[0].position, e[0].color = stops[0][0], (*stops[0][1], 1); e[1].position, e[1].color = stops[-1][0], (*stops[-1][1], 1)
    for p, c in stops[1:-1]: x = e.new(p); x.color = (*c, 1)
    return r.outputs[0]

def noise(nt, vec, scale, detail=6, dist=0, rough=.55):
    n = nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = detail; n.inputs['Distortion'].default_value = dist; n.inputs['Roughness'].default_value = rough
    nt.links.new(vec, n.inputs['Vector']); return n.outputs[0]

def coords(nt, scale=(1, 1, 1), loc=(0, 0, 0)):
    c = nt.nodes.new('ShaderNodeTexCoord'); m = nt.nodes.new('ShaderNodeMapping'); m.inputs['Scale'].default_value = scale; m.inputs['Location'].default_value = loc
    nt.links.new(c.outputs['Object'], m.inputs[0]); return m.outputs[0]

def math_(nt, op, a, b):
    m = nt.nodes.new('ShaderNodeMath'); m.operation = op
    for i, v in enumerate((a, b)):
        if isinstance(v, (int, float)): m.inputs[i].default_value = v
        else: nt.links.new(v, m.inputs[i])
    return m.outputs[0]

def mix(nt, f, a, b, kind='MULTIPLY'):
    m = nt.nodes.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = kind
    if isinstance(f, (int, float)): m.inputs[0].default_value = f
    else: nt.links.new(f, m.inputs[0])
    nt.links.new(a, m.inputs[6]); nt.links.new(b, m.inputs[7]); return m.outputs[2]

def wood(stops, seed):
    def b(nt):
        flow = noise(nt, coords(nt, (.35, 1.7, 1), (seed, seed * 2, 0)), 1.5, 3, .6)            # wide cathedral figure
        ring = nt.nodes.new('ShaderNodeMath'); ring.operation = 'PINGPONG'; ring.inputs[1].default_value = .5; nt.links.new(math_(nt, 'MULTIPLY', flow, 11), ring.inputs[0])
        k = math_(nt, 'ADD', math_(nt, 'MULTIPLY', ring.outputs[0], .75), math_(nt, 'MULTIPLY', noise(nt, coords(nt, (.8, 26, 1), (seed, 0, 0)), 2.6, 5), .62))
        base = ramp(nt, k, stops)
        pores = ramp(nt, noise(nt, coords(nt, (2.2, 90, 1), (0, seed, 0)), 3, 2), [(.33, (.35, .33, .32)), (.46, (1, 1, 1))])
        return mix(nt, .8, base, pores)
    return b

def discs(name, n=1024):
    y, x = np.mgrid[-1:1:n*1j, -1:1:n*1j].astype(np.float32); return x, -y

def smooth(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def fbm(n, octaves=7, seed=0, power=1.6):
    r = np.random.default_rng(seed); f = np.fft.fftfreq(n); d = np.hypot(*np.meshgrid(f, f)); d[0, 0] = 1
    s = np.fft.fft2(r.normal(size=(n, n))) / d ** power; s[0, 0] = 0; a = np.real(np.fft.ifft2(s)); a -= a.min(); return (a / a.max()).astype(np.float32)

def splatter(n=1024):
    x, y = discs('s', n); img = np.empty((n, n, 3), np.float32); img[:] = (.80, .83, .86)
    ang = np.arctan2(y, x); rad = np.hypot(x, y)
    for color, count in (((.02, .10, .62), 90), ((.97, .97, .95), 46), ((.03, .16, .78), 60)):
        for _ in range(count):
            a = rng.uniform(-pi, pi); r0 = rng.uniform(.30, .55); r1 = r0 + rng.gamma(2, .13); w = rng.uniform(.006, .030)
            d = np.abs((ang - a + pi) % (2 * pi) - pi) * rad; t = np.clip((rad - r0) / (r1 - r0), 0, 1)
            wob = .35 * np.sin(rad * rng.uniform(18, 46) + rng.uniform(0, 6)); wid = w * (np.clip(np.sin(pi * t), 0, 1) ** .55) * (1 + wob * t) * (.45 + rad)
            m = smooth(wid + .003, wid - .001, d) * ((rad > r0) & (rad < r1)); img += (np.array(color, np.float32) - img) * m[..., None]
            for _ in range(2):
                q = r1 + rng.uniform(.02, .16); b = a + rng.normal(0, .02); s = rng.uniform(.005, .017)
                m = smooth(s + .002, s - .002, np.hypot(x - q * cos(b), y - q * sin(b))); img += (np.array(color, np.float32) - img) * m[..., None]
    save('splatter', img)

def cosmic(n=1024):
    x, y = discs('c', n); rad = np.hypot(x, y); ang = np.arctan2(y, x)
    a, b, c = fbm(n, seed=3), fbm(n, seed=11), fbm(n, seed=19, power=1.35)
    arms = .5 + .5 * np.cos(2 * (ang - 3.4 * np.log(rad + .12)) + 5 * (a - .5)); glow = np.exp(-(rad / .42) ** 2)
    dust = smooth(.42, .72, c); neb = np.clip(arms * (.35 + .9 * c) * np.exp(-(rad / .85) ** 2) * 1.35, 0, 1)
    img = np.array([.010, .012, .045])[None, None] + neb[..., None] * np.array([.10, .16, .62]) + (neb * smooth(.35, .75, a))[..., None] * np.array([.62, .06, .46]) + (neb ** 2 * smooth(.45, .8, b))[..., None] * np.array([.20, .55, .62]) + glow[..., None] * np.array([1, .72, .46]) * .75
    img = img * (1 - .55 * dust[..., None] * (1 - glow[..., None])); img = np.clip(img, 0, 1) ** (1 / 2.0)
    for _ in range(1500):
        px, py = rng.integers(2, n - 3, 2); v = rng.power(.35) ; tint = np.array([[1, .9, .8], [.8, .9, 1], [1, 1, 1]][rng.integers(3)]); img[py, px] += v * tint
        if v > .93: img[py-1:py+2, px-1:px+2] += .45 * tint
    save('cosmic', np.clip(img, 0, 1).astype(np.float32))

def scratches(n=1024):
    """White on black: hairlines across the grooves, scuffs along them and dust."""
    x, y = discs('w', n); rad = np.hypot(x, y); img = np.zeros((n, n), np.float32)
    for _ in range(95):
        a = rng.uniform(0, 2 * pi); d0 = rng.uniform(-.95, .95); l = rng.gamma(1.6, .10); mid = rng.uniform(-.9, .9); bend = rng.normal(0, .12)
        u = x * cos(a) + y * sin(a) - mid; v = -x * sin(a) + y * cos(a) - d0 - bend * u * u
        img = np.maximum(img, np.exp(-(v / .0013) ** 2) * smooth(l, l * .5, np.abs(u)) * rng.uniform(.2, .95))
    arc = np.zeros(n * 2, np.float32); ang = np.arctan2(y, x)
    for _ in range(26):
        r0 = rng.uniform(.36, .97); a0 = rng.uniform(-pi, pi); s = rng.uniform(.1, .5); d = np.abs((ang - a0 + pi) % (2 * pi) - pi)
        img = np.maximum(img, np.exp(-((rad - r0) / .0014) ** 2) * smooth(s, s * .3, d) * rng.uniform(.2, .6))
    scuff = smooth(.60, .80, fbm(n, seed=5, power=1.2)) * .20; img = np.maximum(img, scuff * (rng.random((n, n)) > .55))
    for _ in range(900):
        px, py = rng.integers(1, n - 2, 2); img[py, px] = rng.uniform(.3, 1)
        if rng.random() > .85: img[py:py+2, px:px+2] = .8
    save('scratches', np.repeat(np.clip(img, 0, 1)[..., None], 3, 2))

def grooves(n=2048):
    """One radius of the record, from the spindle to the rim: normal x, then roughness. Turned into a ring by the polar UVs."""
    r = np.linspace(0, 1.5, n); h = np.zeros(n); rough = np.full(n, .30)
    edges = [.62, .77, .90, 1.05, 1.17, 1.31, 1.452]; zone = (r > .615) & (r < 1.458)
    env = .55 + .45 * np.interp(np.arange(n), np.linspace(0, n, 260), rng.random(260)); h[zone] = ((rng.random(n) - .5) * env)[zone]
    gap = np.min([np.abs(r - e) for e in edges], 0); k = smooth(.004, .010, gap); h *= k; rough[zone] = (.24 + .10 * env)[zone]; rough[gap < .006] = .22; rough[~zone] = .20
    nx = np.gradient(h, r) * .00016; nx = np.clip(nx, -.75, .75); a = np.zeros((4, n, 3), np.float32); a[..., 0] = .5 + .5 * nx; a[..., 1] = .5; a[..., 2] = .5 + .5 * np.sqrt(1 - nx ** 2); save('groove-normal', a)
    b = np.zeros((4, n, 3), np.float32); b[..., 1] = rough; save('groove-rough', b)

def brushed(n=512):
    f = np.fft.fftfreq(n); fx, fy = np.meshgrid(f, f); s = np.fft.fft2(rng.normal(size=(n, n))) * np.exp(-(fx * 150) ** 2) * np.exp(-(fy * 1.6) ** 2); h = np.real(np.fft.ifft2(s)); h /= np.abs(h).max()
    ny = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * .55; a = np.zeros((n, n, 3), np.float32); a[..., 0] = .5; a[..., 1] = .5 + .5 * ny; a[..., 2] = .5 + .5 * np.sqrt(1 - ny ** 2); save('brushed', a)

JOBS = {'walnut': lambda: paint('walnut', 1024, 840, wood([(.18, (.030, .012, .006)), (.50, (.115, .046, .020)), (.80, (.235, .108, .050)), (1.0, (.31, .155, .075))], 3)),
    'rosewood': lambda: paint('rosewood', 1024, 840, wood([(.18, (.010, .003, .003)), (.52, (.060, .014, .010)), (.82, (.135, .036, .022)), (1.0, (.19, .062, .036))], 9)),
    'splatter': splatter, 'cosmic': cosmic, 'scratches': scratches, 'grooves': grooves, 'brushed': brushed}
for n in sys.argv[sys.argv.index('--') + 1:] or JOBS: JOBS[n]()
print('Saved all')
