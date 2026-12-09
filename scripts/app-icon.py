<<<<<<< HEAD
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
=======
# Renders the app icon on a 1.5x canvas (the Android adaptive-icon canvas: 108dp, of which the middle 72dp shows).
from PIL import Image, ImageDraw
import math, random, os, sys
OUTDIR=sys.argv[1]
S=2048; P=512; B=S+2*P   # big canvas 3072
OUT=(40,20,70)
def background():
    bg=Image.new('RGB',(B,B),(120,60,220)); d=ImageDraw.Draw(bg)
    cx,cy=B//2,P+int(S*0.50); n=20
    for i in range(n):
        a0=2*math.pi*i/n+0.1; a1=2*math.pi*(i+1)/n+0.1
        col=(140,70,235) if i%2 else (255,80,170); R=B*1.6
        d.polygon([(cx,cy),(cx+R*math.cos(a0),cy+R*math.sin(a0)),(cx+R*math.cos(a1),cy+R*math.sin(a1))],fill=col)
    d.ellipse([cx-760,cy-800,cx+760,cy+720],fill=(255,214,60),outline=OUT,width=28)
    d.ellipse([cx-640,cy-680,cx+640,cy+600],fill=(255,238,130))
    random.seed(7); gy=P+int(S*0.80); px=64
    for y in range(gy,B,px):
        for x in range(0,B,px):
            if y<gy+3*px: g=random.choice([(52,168,60),(64,186,70),(44,150,54),(76,200,80)])
            else: g=random.choice([(122,78,46),(108,66,38),(136,90,54),(96,58,34)])
            d.rectangle([x,y,x+px,y+px],fill=g)
    for x in range(0,B,px):
        if random.random()<0.5: d.rectangle([x,gy+3*px,x+px,gy+4*px],fill=(52,168,60))
    d.line([(0,gy),(B,gy)],fill=OUT,width=28)
    return bg
def foreground():
    ch=Image.new('RGBA',(B,B),(0,0,0,0)); c=ImageDraw.Draw(ch); W=30
    SK=(232,178,140); HA=(92,52,34); HA2=(70,38,24); BL=(40,98,214); BL2=(28,70,170); GO=(250,200,50)
    hx,hy=B//2,P+860; o=P
    c.rounded_rectangle([hx-470,o+1330,hx+470,B+600],radius=200,fill=BL,outline=OUT,width=W)
    c.rounded_rectangle([hx-700,o+1400,hx-440,B+600],radius=130,fill=BL,outline=OUT,width=W)
    c.rounded_rectangle([hx+440,o+1400,hx+700,B+600],radius=130,fill=BL,outline=OUT,width=W)
    c.rounded_rectangle([hx-250,o+1250,hx+250,o+1420],radius=80,fill=BL2,outline=OUT,width=W)
    for i in range(-5,6):
        x=hx+i*62; y=o+1470+int(110*(1-(i/5.5)**2))
        c.ellipse([x-24,y-24,x+24,y+24],fill=GO,outline=OUT,width=8)
    c.rectangle([hx+60,o+1700,hx+200,o+1820],fill=BL2)
    for sx in (-1,1):
        c.ellipse([hx+sx*500-190,hy-200,hx+sx*500+190,hy+180],fill=HA,outline=OUT,width=W)
    c.ellipse([hx-480,hy-470,hx+480,hy+470],fill=SK,outline=OUT,width=W)
    for x in range(-380,381,152):
        c.ellipse([hx+x-120,hy-330,hx+x+120,hy-90],fill=HA,outline=OUT,width=20)
    c.rounded_rectangle([hx-450,hy-330,hx+450,hy-190],radius=50,fill=HA2,outline=OUT,width=W)
    for sx in (-1,1):
        ex=hx+sx*190; ey=hy+10
        c.ellipse([ex-105,ey-125,ex+105,ey+125],fill=(255,255,255),outline=OUT,width=22)
        c.ellipse([ex-62+sx*12,ey-62,ex+62+sx*12,ey+82],fill=(40,30,50))
        c.ellipse([ex-40+sx*12,ey-50,ex+5+sx*12,ey-5],fill=(255,255,255))
    for sx in (-1,1):
        c.ellipse([hx+sx*330-80,hy+140,hx+sx*330+80,hy+250],fill=(255,130,150))
    c.ellipse([hx-60,hy+70,hx+60,hy+170],fill=HA)
    c.pieslice([hx-170,hy+90,hx+170,hy+380],20,160,fill=(120,30,50),outline=OUT,width=22)
    c.ellipse([hx-70,hy+290,hx+70,hy+390],fill=(255,110,130))
    ch=ch.rotate(8,resample=Image.BICUBIC,center=(hx,o+1400))
    d=ImageDraw.Draw(ch)
    def star(x,y,r,col):
        pts=[]
        for i in range(8):
            a=math.pi/4*i-math.pi/2; rr=r if i%2==0 else r*0.32
            pts.append((o+x+rr*math.cos(a),o+y+rr*math.sin(a)))
        d.polygon(pts,fill=col,outline=OUT,width=14)
    star(300,330,150,(255,255,255)); star(1760,420,110,(120,240,255)); star(1700,1180,80,(255,255,255)); star(260,1250,90,(120,240,255))
    gx,gy2=o+1690,o+1560
    d.polygon([(gx,gy2-170),(gx+140,gy2-40),(gx,gy2+170),(gx-140,gy2-40)],fill=(60,230,200),outline=OUT,width=22)
    d.polygon([(gx,gy2-170),(gx+140,gy2-40),(gx,gy2-40)],fill=(150,255,235))
    d.line([(gx-140,gy2-40),(gx+140,gy2-40)],fill=OUT,width=14)
    return ch
bg=background(); fg=foreground()
full=bg.convert('RGBA'); full.alpha_composite(fg)
sq=full.crop((P,P,P+S,P+S)).convert('RGB')
L=Image.LANCZOS
os.makedirs(OUTDIR,exist_ok=True)
sq.resize((512,512),L).save(os.path.join(OUTDIR,'icon-512.png'),optimize=True)
mask=Image.new('L',(S,S),0); ImageDraw.Draw(mask).ellipse([0,0,S-1,S-1],fill=255)
rnd=sq.convert('RGBA'); rnd.putalpha(mask)
for name,dp in (('mdpi',1),('hdpi',1.5),('xhdpi',2),('xxhdpi',3),('xxxhdpi',4)):
    d=os.path.join(OUTDIR,'android-res','mipmap-'+name); os.makedirs(d,exist_ok=True)
    a=int(48*dp); b=int(108*dp)
    sq.resize((a,a),L).save(os.path.join(d,'ic_launcher.png'),optimize=True)
    rnd.resize((a,a),L).save(os.path.join(d,'ic_launcher_round.png'),optimize=True)
    fg.resize((b,b),L).save(os.path.join(d,'ic_launcher_foreground.png'),optimize=True)
    bg.resize((b,b),L).save(os.path.join(d,'ic_launcher_background.png'),optimize=True)
d=os.path.join(OUTDIR,'android-res','mipmap-anydpi-v26'); os.makedirs(d,exist_ok=True)
xml='<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@mipmap/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n'
for n in ('ic_launcher.xml','ic_launcher_round.xml'): open(os.path.join(d,n),'w').write(xml)
# preview of the adaptive icon as a circle-masked phone would show it
prev=full.crop((P,P,P+S,P+S)); prev.putalpha(mask); prev.resize((256,256),L).save('/tmp/adaptive-preview.png')
>>>>>>> 28d4ea8 (0.6.218: Worlds and My World tabs, Open and Dreneric worlds, grown-up switches, free-plan throttle (EPIC-12, SPEC-113))
