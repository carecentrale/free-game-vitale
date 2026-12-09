# Builds every app icon file from the art layers in www/app-icon/source/ (SPEC-112, 9 Dec 2026).
# The layers are 1536 x 1536 px, the Android adaptive-icon canvas (108 dp); the middle 1024 px (72 dp) is the part that shows.
# Nothing is drawn here: small sizes are the full icon scaled down with Lanczos. Running it twice gives the same files.
# Run from the repository root:  python scripts/app-icon.py www/app-icon
from PIL import Image, ImageDraw, PngImagePlugin
import io, os, sys

OUTDIR = sys.argv[1]
SRC = os.path.join(OUTDIR, 'source')
WWW = os.path.dirname(os.path.abspath(OUTDIR))   # the website folder (www) for the tab and home-screen icons
L = Image.LANCZOS
CANVAS, SHOW = 1536, 1024
CUT = (CANVAS - SHOW) // 2                        # 256 px of bleed on each side

def layer(name, mode):
    im = Image.open(os.path.join(SRC, name)).convert(mode)
    assert im.size == (CANVAS, CANVAS), name + ' must be 1536 x 1536'
    return im

bg = layer('icon-background.png', 'RGB')
fg = layer('icon-foreground.png', 'RGBA')
mono = layer('icon-monochrome.png', 'RGBA')

full = bg.convert('RGBA'); full.alpha_composite(fg)
sq = full.crop((CUT, CUT, CUT + SHOW, CUT + SHOW)).convert('RGB')   # the icon as it shows: a full square, no transparency

SRGB = PngImagePlugin.PngInfo(); SRGB.add(b'sRGB', b'\x00')   # the PNG sRGB marker (no profile, so no date inside)
def save(im, path, srgb=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    kw = {'optimize': True}
    if srgb: kw['pnginfo'] = SRGB
    im.save(path, **kw)

# Google Play icon: 512 x 512, 32-bit PNG (every pixel fully opaque), sRGB, full square, no shadow.
play = sq.resize((512, 512), L).convert('RGBA')
save(play, os.path.join(OUTDIR, 'icon-512.png'), srgb=True)

# Android: square and round icons, the two adaptive layers and the monochrome layer (Android 13 themed icons).
mask = Image.new('L', (SHOW, SHOW), 0); ImageDraw.Draw(mask).ellipse([0, 0, SHOW - 1, SHOW - 1], fill=255)
rnd = sq.convert('RGBA'); rnd.putalpha(mask)
for name, dp in (('mdpi', 1), ('hdpi', 1.5), ('xhdpi', 2), ('xxhdpi', 3), ('xxxhdpi', 4)):
    d = os.path.join(OUTDIR, 'android-res', 'mipmap-' + name)
    a = int(48 * dp); b = int(108 * dp)
    save(sq.resize((a, a), L), os.path.join(d, 'ic_launcher.png'))
    save(rnd.resize((a, a), L), os.path.join(d, 'ic_launcher_round.png'))
    save(fg.resize((b, b), L), os.path.join(d, 'ic_launcher_foreground.png'))
    save(bg.resize((b, b), L), os.path.join(d, 'ic_launcher_background.png'))
    save(mono.resize((b, b), L), os.path.join(d, 'ic_launcher_monochrome.png'))
d = os.path.join(OUTDIR, 'android-res', 'mipmap-anydpi-v26'); os.makedirs(d, exist_ok=True)
xml = ('<?xml version="1.0" encoding="utf-8"?>\n'
       '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
       '    <background android:drawable="@mipmap/ic_launcher_background"/>\n'
       '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
       '    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n'
       '</adaptive-icon>\n')
for n in ('ic_launcher.xml', 'ic_launcher_round.xml'):
    with open(os.path.join(d, n), 'w', newline='\n') as f: f.write(xml)

# Website: tab icon (16 and 32 px inside one .ico), the top bar's brand mark, and the home-screen icons.
sq.resize((32, 32), L).save(os.path.join(WWW, 'favicon.ico'), format='ICO', sizes=[(16, 16), (32, 32)],
                            append_images=[sq.resize((16, 16), L)])
save(sq.resize((96, 96), L), os.path.join(WWW, 'icon-96.png'))
save(sq.resize((192, 192), L), os.path.join(WWW, 'icon-192.png'))
save(sq.resize((180, 180), L), os.path.join(WWW, 'apple-touch-icon.png'))   # RGB: no transparency (iPhone, iPad)
