from PIL import Image, ImageDraw, ImageFilter, ImageFont
import os
BASE=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(BASE,'build'),exist_ok=True)
os.makedirs(os.path.join(BASE,'assets'),exist_ok=True)

def gradient(size, top, bottom):
    img=Image.new('RGB',(1,size))
    for y in range(size):
        r=int(top[0]+(bottom[0]-top[0])*y/size)
        g=int(top[1]+(bottom[1]-top[1])*y/size)
        b=int(top[2]+(bottom[2]-top[2])*y/size)
        img.putpixel((0,y),(r,g,b))
    return img.resize((size,size))

def squircle_mask(size, inset_ratio=0.06, radius_ratio=0.225):
    m=Image.new('L',(size,size),0)
    d=ImageDraw.Draw(m)
    i=int(size*inset_ratio)
    d.rounded_rectangle([i,i,size-i,size-i],radius=int(size*radius_ratio),fill=255)
    return m

def draw_folder(d, cx, cy, w, alpha=255):
    # simple folder: back tab + front body, white with soft shading
    h=w*0.72
    x0,y0=cx-w/2,cy-h/2
    tab_w=w*0.42
    d.rounded_rectangle([x0,y0,x0+tab_w,y0+h*0.30],radius=w*0.05,fill=(255,255,255,190))
    d.rounded_rectangle([x0,y0+h*0.16,x0+w,y0+h],radius=w*0.07,fill=(255,255,255,alpha))
    # inner line suggesting opening
    d.rounded_rectangle([x0+w*0.07,y0+h*0.30,x0+w*0.93,y0+h*0.40],radius=w*0.04,fill=(120,170,255,110))

def make_icon(size=1024):
    canvas=Image.new('RGBA',(size,size),(0,0,0,0))
    # soft shadow
    shadow=Image.new('RGBA',(size,size),(0,0,0,0))
    sd=ImageDraw.Draw(shadow)
    i=int(size*0.06)
    sd.rounded_rectangle([i,i+int(size*0.02),size-i,size-i+int(size*0.02)],radius=int(size*0.225),fill=(30,60,120,90))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(size*0.02)))
    grad=gradient(size,(96,165,250),(37,99,235)).convert('RGBA')
    # subtle top highlight
    hl=Image.new('RGBA',(size,size),(0,0,0,0))
    hd=ImageDraw.Draw(hl)
    hd.ellipse([-size*0.2,-size*0.55,size*1.2,size*0.35],fill=(255,255,255,55))
    grad.alpha_composite(hl.filter(ImageFilter.GaussianBlur(size*0.06)))
    canvas.paste(grad,(0,0),squircle_mask(size))
    d=ImageDraw.Draw(canvas)
    draw_folder(d,size/2,size*0.52,size*0.56)
    # small cloud dot accent
    r=size*0.055
    cx,cy=size*0.685,size*0.665
    d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(255,255,255,255))
    d.ellipse([cx-r*0.55,cy-r*0.55,cx+r*0.55,cy+r*0.55],fill=(37,99,235,255))
    return canvas

icon=make_icon()
icon.save(f'{BASE}/build/icon.png')
icon.save(f'{BASE}/assets/icon.png')
icon.save(f'{BASE}/build/icon.ico',sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])

# Banner 1280x400
W,H=1280,400
banner=Image.new('RGB',(W,H),(246,248,252))
# soft gradient wash
wash=gradient(H,(238,244,255),(250,250,252)).resize((W,H))
banner.paste(wash,(0,0))
# decorative blurred circles
dec=Image.new('RGBA',(W,H),(0,0,0,0))
dd=ImageDraw.Draw(dec)
dd.ellipse([W-420,-220,W+120,320],fill=(147,197,253,90))
dd.ellipse([W-260,180,W+60,520],fill=(191,219,254,80))
banner.paste(Image.alpha_composite(banner.convert('RGBA'),dec.filter(ImageFilter.GaussianBlur(40))).convert('RGB'),(0,0))
ic=icon.resize((240,240),Image.LANCZOS)
banner.paste(ic,(90,80),ic)
def font(sz,bold=True):
    paths=['C:/Windows/Fonts/arialbd.ttf' if bold else 'C:/Windows/Fonts/arial.ttf',
           '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
           '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']
    for p in paths:
        if os.path.exists(p): return ImageFont.truetype(p,sz)
    return ImageFont.load_default()
d=ImageDraw.Draw(banner)
d.text((390,118),'Muse Drive',font=font(76),fill=(17,24,39))
d.text((394,216),'Your Muse Drive and local files, in one Windows app.',font=font(31,False),fill=(75,85,99))
banner.save(f'{BASE}/assets/banner.png')
print('icon+banner done')
