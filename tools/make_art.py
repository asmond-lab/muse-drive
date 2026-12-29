"""Generate the Muse Drive icon and README banner as one matching set.

Both pieces share the same palette, diagonal gradient, squircle shape and
folder motif, and the banner embeds the exact icon artwork, so the app icon
and the banner always look like they belong together. CI runs this script on
every release and commits the generated files back to the repository.
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import os

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(BASE, 'build'), exist_ok=True)
os.makedirs(os.path.join(BASE, 'assets'), exist_ok=True)

# ---- shared design language -------------------------------------------------
# One palette for icon and banner: violet -> blue -> deep blue, with a teal
# accent dot. The banner background is the same gradient, deepened.
GRAD_TOP = (124, 108, 255)      # violet
GRAD_MID = (59, 130, 246)       # blue
GRAD_BOTTOM = (37, 99, 235)     # deep blue
BANNER_TOP = (76, 64, 180)      # deepened violet
BANNER_MID = (37, 78, 190)      # deepened blue
BANNER_BOTTOM = (23, 52, 140)   # deep navy blue
ACCENT = (45, 212, 191)         # teal dot, used in both pieces
INK = (255, 255, 255)
SUBINK = (203, 213, 255)


def _lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def _ramp(stops, t):
    """Sample a multi-stop color ramp at t in [0, 1]."""
    if t <= 0:
        return stops[0]
    if t >= 1:
        return stops[-1]
    seg = t * (len(stops) - 1)
    i = int(seg)
    return _lerp(stops[i], stops[i + 1], seg - i)


def diagonal_gradient(w, h, stops):
    """Diagonal (top-left to bottom-right) gradient, same direction everywhere."""
    small = 256
    img = Image.new('RGB', (small, small))
    px = img.load()
    for y in range(small):
        for x in range(small):
            px[x, y] = _ramp(stops, (x + y) / (2 * (small - 1)))
    return img.resize((w, h), Image.BICUBIC)


def squircle_mask(size, inset_ratio=0.055, radius_ratio=0.235):
    m = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(m)
    i = int(size * inset_ratio)
    d.rounded_rectangle([i, i, size - i, size - i],
                        radius=int(size * radius_ratio), fill=255)
    return m


def draw_folder(d, cx, cy, w, alpha=255):
    """The shared folder motif: white folder, soft inner line, teal dot."""
    h = w * 0.72
    x0, y0 = cx - w / 2, cy - h / 2
    # back panel with tab, slightly translucent so the gradient shows through
    d.rounded_rectangle([x0, y0, x0 + w * 0.44, y0 + h * 0.32],
                        radius=w * 0.055, fill=(255, 255, 255, int(200*alpha/255)))
    d.rounded_rectangle([x0, y0 + h * 0.14, x0 + w, y0 + h],
                        radius=w * 0.075, fill=(255, 255, 255, alpha))
    # opening line in the gradient's mid blue
    d.rounded_rectangle([x0 + w * 0.07, y0 + h * 0.30, x0 + w * 0.93, y0 + h * 0.41],
                        radius=w * 0.045, fill=GRAD_MID + (int(110*alpha/255),))
    # teal accent dot, bottom right of the folder
    r = w * 0.062
    dx, dy = x0 + w * 0.845, y0 + h * 0.80
    d.ellipse([dx - r, dy - r, dx + r, dy + r], fill=ACCENT + (alpha,))


def make_icon(size=1024):
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    # soft shadow under the squircle
    shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    i = int(size * 0.055)
    sd.rounded_rectangle([i, i + int(size * 0.022), size - i, size - i + int(size * 0.022)],
                         radius=int(size * 0.235), fill=(23, 52, 140, 110))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(size * 0.02)))
    # squircle body: the shared diagonal gradient
    grad = diagonal_gradient(size, size, [GRAD_TOP, GRAD_MID, GRAD_BOTTOM]).convert('RGBA')
    # gentle top-left highlight, macOS style
    hl = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    hd.ellipse([-size * 0.25, -size * 0.6, size * 0.95, size * 0.3],
               fill=(255, 255, 255, 60))
    grad.alpha_composite(hl.filter(ImageFilter.GaussianBlur(size * 0.07)))
    canvas.paste(grad, (0, 0), squircle_mask(size))
    # hairline rim so the icon reads on dark and light backgrounds alike
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle([i, i, size - i, size - i], radius=int(size * 0.235),
                        outline=(255, 255, 255, 70), width=max(2, size // 256))
    draw_folder(d, size / 2, size * 0.525, size * 0.56)
    return canvas


icon = make_icon()
icon.save(f'{BASE}/build/icon.png')
icon.save(f'{BASE}/assets/icon.png')
icon.save(f'{BASE}/build/icon.ico',
          sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

# ---- banner: same gradient, same squircle/folder language -------------------
W, H = 1280, 400
banner = diagonal_gradient(W, H, [BANNER_TOP, BANNER_MID, BANNER_BOTTOM]).convert('RGBA')

# decorative echoes of the icon: large translucent squircles and folder shapes
dec = Image.new('RGBA', (W, H), (0, 0, 0, 0))
dd = ImageDraw.Draw(dec)
dd.rounded_rectangle([W - 330, -190, W + 130, 270], radius=110,
                     outline=(255, 255, 255, 46), width=3)
dd.rounded_rectangle([W - 210, 210, W + 90, 510], radius=80,
                     fill=(255, 255, 255, 22))
draw_folder(dd, W - 96, 78, 128, alpha=90)
banner.alpha_composite(dec.filter(ImageFilter.GaussianBlur(1.2)))
# soft glow behind the icon, in the accent teal
glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([-60, 20, 430, 380], fill=ACCENT + (70,))
banner.alpha_composite(glow.filter(ImageFilter.GaussianBlur(70)))

# the exact icon artwork, set into the banner
ic = icon.resize((248, 248), Image.LANCZOS)
banner.alpha_composite(ic, (86, (H - 248) // 2))


def font(sz, bold=True):
    paths = ['C:/Windows/Fonts/segoeuib.ttf' if bold else 'C:/Windows/Fonts/segoeui.ttf',
             'C:/Windows/Fonts/arialbd.ttf' if bold else 'C:/Windows/Fonts/arial.ttf',
             '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf' if bold
             else '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
             '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold
             else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
    for p in paths:
        if os.path.exists(p):
            return ImageFont.truetype(p, sz)
    return ImageFont.load_default()


d = ImageDraw.Draw(banner)
d.text((392, 104), 'Muse Drive', font=font(78), fill=INK)
d.text((396, 206), 'Your Muse Drive and local files, in one Windows app.',
       font=font(30, False), fill=SUBINK)
# small accent rule echoing the folder's teal dot
d.rounded_rectangle([396, 262, 452, 270], radius=4, fill=ACCENT)
banner.convert('RGB').save(f'{BASE}/assets/banner.png')
print('icon+banner done (matching set)')
