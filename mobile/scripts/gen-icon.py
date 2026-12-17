"""Generates the PaisaDuniya app icon, splash mark, every Android mipmap and the flat SVG logo.
Run: python3 scripts/gen-icon.py   (needs Pillow)
Mark: gold P (Paisa) + globe (Duniya) + champagne orbit (money moving) + arrow, on black.  Colours follow the Onyx Gold design."""
import math, os
from PIL import Image, ImageDraw, ImageChops

ROOT = os.path.join(os.path.dirname(__file__), '..')
GOLD_HI, GOLD, GOLD_LO = (243, 226, 179), (217, 184, 114), (162, 126, 61)
DEEP, CHAMPAGNE, INK = (201, 163, 91), (255, 240, 199), (21, 18, 11)
TILE_TOP, TILE_BOTTOM = (36, 33, 26), (10, 10, 12)

# ---- geometry on a 100-unit grid (shared by the PNG painter and the SVG writer) -------------------------------------------
SKEW = 0.12                                  # italic lean of the P
STEM = (24, 10, 47, 95, 5)                   # x0 y0 x1 y1 radius
BOWL = (24, 10, 84, 68, 29)
GLOBE = (55, 39, 17)                         # cx cy r
ORBIT = dict(cx=50, cy=50, rx=44, ry=14, rot=-24, t0=200, t1=-38, w=4.6)
def orbit_pt(t):
    a = math.radians(t); x, y = ORBIT['rx'] * math.cos(a), ORBIT['ry'] * math.sin(a); r = math.radians(ORBIT['rot'])
    return ORBIT['cx'] + x * math.cos(r) - y * math.sin(r), ORBIT['cy'] + x * math.sin(r) + y * math.cos(r)

def mark(size, scale, dx=0, dy=0, mono=False, ss=2):
    """RGBA layer of the full-colour (or single-colour) mark. The 100-grid is mapped to `size*scale` pixels, centred."""
    N = size * ss; S = N * scale / 100.0; ox = N * (1 - scale) / 2 + dx * N; oy = N * (1 - scale) / 2 + dy * N
    P = lambda x, y: (ox + x * S, oy + y * S)
    col = lambda c: (0, 0, 0, 255) if mono else c + (255,)
    out = Image.new('RGBA', (N, N), (0, 0, 0, 0))

    # P: stem + bowl, then lean it
    pm = Image.new('L', (N, N), 0); d = ImageDraw.Draw(pm)
    for (x0, y0, x1, y1, r) in (STEM, BOWL):
        a, b = P(x0, y0), P(x1, y1); d.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=r * S, fill=255)
    pm = pm.transform((N, N), Image.AFFINE, (1, SKEW, -SKEW * (oy + 50 * S), 0, 1, 0), Image.BICUBIC)
    if mono: face = Image.new('RGBA', (N, N), col(GOLD))
    else:
        face = vgrad(64, GOLD_HI, GOLD_LO).resize((N, N)).convert('RGBA')
    out.paste(face, (0, 0), pm)

    # globe lines, white, inside the bowl
    lines = Image.new('L', (N, N), 0); ld = ImageDraw.Draw(lines); cx, cy, r = GLOBE; w = 2.4 * S
    c = P(cx, cy)
    def ring(bx, by, rx, ry):
        ld.ellipse([bx - rx * S, by - ry * S, bx + rx * S, by + ry * S], outline=255, width=int(w))
    ring(c[0], c[1], r, r); ring(c[0], c[1], r * 0.42, r)
    ld.line([P(cx - r, cy), P(cx + r, cy)], fill=255, width=int(w))
    for off in (-0.5, 0.5):
        yy = cy + off * r; half = math.sqrt(max(0, r * r - (off * r) ** 2)); ld.line([P(cx - half, yy), P(cx + half, yy)], fill=255, width=int(w * 0.8))
    ld.line([P(cx, cy - r), P(cx, cy + r)], fill=255, width=int(w))
    out.paste(Image.new('RGBA', (N, N), INK + (255,) if not mono else (0, 0, 0, 0)), (0, 0), lines)

    # orbit (gradient emerald -> mint) with round caps, passing over the P
    om = Image.new('L', (N, N), 0); od = ImageDraw.Draw(om); pts = [P(*orbit_pt(ORBIT['t0'] + (ORBIT['t1'] - ORBIT['t0']) * i / 120)) for i in range(121)]
    rad = ORBIT['w'] * S / 2
    for (x, y) in pts: od.ellipse([x - rad, y - rad, x + rad, y + rad], fill=255)
    grad = Image.new('RGBA', (N, N)); gp = grad.load()
    x0, x1 = pts[0][0], pts[-1][0]
    for yy in range(0, N, 1):
        pass
    gl = Image.linear_gradient('L').resize((N, N)).rotate(90)       # horizontal ramp
    ramp = Image.merge('RGBA', [Image.eval(gl, lambda v, a=a, b=b: int(a + (b - a) * v / 255)) for a, b in zip(DEEP + (255,), CHAMPAGNE + (255,))])
    out.paste(Image.new('RGBA', (N, N), (0, 0, 0, 255)) if mono else ramp, (0, 0), om)

    # arrow head at the orbit's end, pointing along the tangent
    ang = math.radians(-50); L = 17 * S; ex, ey = P(87, 17)
    tip = (ex + math.cos(ang) * L * 0.55, ey + math.sin(ang) * L * 0.55)
    base = lambda s: (ex - math.cos(ang) * L * 0.45 + math.cos(ang + math.pi / 2) * s * L * 0.55, ey - math.sin(ang) * L * 0.45 + math.sin(ang + math.pi / 2) * s * L * 0.55)
    ad = Image.new('L', (N, N), 0); ImageDraw.Draw(ad).polygon([tip, base(1), base(-1)], fill=255)
    out.paste(Image.new('RGBA', (N, N), (0, 0, 0, 255) if mono else col(CHAMPAGNE)), (0, 0), ad)
    return out.resize((size, size), Image.LANCZOS)

def vgrad(size, top, bottom):
    im = Image.new('RGB', (size, size)); px = im.load()
    for y in range(size):
        t = y / (size - 1); c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        for x in range(size): px[x, y] = c
    return im

def down(im, s): return im.resize((s, s), Image.LANCZOS)
def save(im, path): os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path)

BIG = 1024
bg = vgrad(BIG, TILE_TOP, TILE_BOTTOM).convert('RGBA')
fg = mark(BIG, 0.60)                      # adaptive icons crop to the centre 66%: keep the mark inside it
mono = mark(BIG, 0.60, mono=True)
full = Image.alpha_composite(bg, mark(BIG, 0.74))
A = os.path.join(ROOT, 'assets')
save(bg.convert('RGB'), f'{A}/android-icon-background.png'); save(fg, f'{A}/android-icon-foreground.png'); save(mono, f'{A}/android-icon-monochrome.png')
save(full.convert('RGB'), f'{A}/icon.png'); save(down(full, 96).convert('RGB'), f'{A}/favicon.png')
# splash: the icon as a soft rounded tile (the splash background is the app black)
tile = Image.new('L', (BIG * 2, BIG * 2), 0); ImageDraw.Draw(tile).rounded_rectangle([0, 0, BIG * 2 - 1, BIG * 2 - 1], radius=int(BIG * 2 * .24), fill=255)
sp = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0)); sp.paste(full, (0, 0), tile.resize((BIG, BIG), Image.LANCZOS)); save(sp, f'{A}/splash-icon.png')
# transparent mark for in-app use (dark backgrounds): gold, for dark backgrounds
save(mark(BIG, 0.9), f'{A}/logo-mark.png')

def legacy(size, circle):
    im = down(full, size); m = Image.new('L', (size * 4, size * 4), 0); d = ImageDraw.Draw(m)
    if circle: d.ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    else: d.rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=int(size * 4 * .22), fill=255)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(im, (0, 0), m.resize((size, size), Image.LANCZOS)); return out

for d, (ls, ad) in {'mdpi': (48, 108), 'hdpi': (72, 162), 'xhdpi': (96, 216), 'xxhdpi': (144, 324), 'xxxhdpi': (192, 432)}.items():
    R = f'{ROOT}/android/app/src/main/res/mipmap-{d}'
    save(down(bg, ad).convert('RGB'), f'{R}/ic_launcher_background.png'); save(down(fg, ad), f'{R}/ic_launcher_foreground.png'); save(down(mono, ad), f'{R}/ic_launcher_monochrome.png')
    save(legacy(ls, False), f'{R}/ic_launcher.png'); save(legacy(ls, True), f'{R}/ic_launcher_round.png')

# ---- flat SVG (admin dashboard, web) from the same geometry -----------------------------------------------------------------
def svg(withword=False):
    x0, y0, x1, y1, r = STEM; bx0, by0, bx1, by1, br = BOWL; gx, gy, gr = GLOBE
    pts = [orbit_pt(ORBIT['t0'] + (ORBIT['t1'] - ORBIT['t0']) * i / 60) for i in range(61)]
    path = 'M ' + ' L '.join(f'{x:.2f} {y:.2f}' for x, y in pts)
    ang = math.radians(-50); L = 17; ex, ey = 87, 17
    tip = (ex + math.cos(ang) * L * .55, ey + math.sin(ang) * L * .55)
    b = lambda s: (ex - math.cos(ang) * L * .45 + math.cos(ang + math.pi / 2) * s * L * .55, ey - math.sin(ang) * L * .45 + math.sin(ang + math.pi / 2) * s * L * .55)
    tri = ' '.join(f'{x:.2f},{y:.2f}' for x, y in (tip, b(1), b(-1)))
    vb = '0 0 100 100'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="PaisaDuniya"><defs><linearGradient id="o" x1="0" x2="1"><stop offset="0" stop-color="#C9A35B"/><stop offset="1" stop-color="#FFF0C7"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F3E2B3"/><stop offset=".5" stop-color="#D9B872"/><stop offset="1" stop-color="#A27E3D"/></linearGradient></defs>
<g transform="translate({-SKEW * 50:.2f} 0) skewX({-math.degrees(math.atan(SKEW)):.2f})" fill="url(#g)"><rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="{r}"/><rect x="{bx0}" y="{by0}" width="{bx1 - bx0}" height="{by1 - by0}" rx="{br}"/></g>
<g fill="none" stroke="#15120B" stroke-width="2.4" stroke-linecap="round"><circle cx="{gx}" cy="{gy}" r="{gr}"/><ellipse cx="{gx}" cy="{gy}" rx="{gr * .42:.2f}" ry="{gr}"/><path d="M {gx - gr} {gy} H {gx + gr} M {gx} {gy - gr} V {gy + gr}"/></g>
<path d="{path}" fill="none" stroke="url(#o)" stroke-width="{ORBIT['w']}" stroke-linecap="round" stroke-linejoin="round"/><polygon points="{tri}" fill="#FFF0C7"/></svg>'''
open(f'{ROOT}/assets/logo.svg', 'w').write(svg())
print('PaisaDuniya icons + logo.svg written')
