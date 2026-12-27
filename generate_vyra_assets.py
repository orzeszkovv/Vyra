from pathlib import Path
import wave
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
root=Path(__file__).parent
ui_dir=root/'ui'
parts=sorted(ui_dir.glob('app_part*.js'))
if parts and not (ui_dir/'app.js').exists():
 (ui_dir/'app.js').write_text(''.join(p.read_text(encoding='utf-8') for p in parts),encoding='utf-8')
out=root/'assets'
(out/'demo').mkdir(parents=True,exist_ok=True)
s=1024
im=Image.new('RGBA',(s,s))
ImageDraw.Draw(im).rounded_rectangle((8,8,1015,1015),218,'#0b0c0e','#292935',5)
mask=Image.new('L',im.size)
d=ImageDraw.Draw(mask)
for x,y,h in [(192,347,106),(320,469,154),(448,604,201),(576,524,208),(704,390,162),(832,285,91)]:
 d.rounded_rectangle((x-47,y-h,x+47,y+h),47,255)
grad=Image.linear_gradient('L').rotate(90).resize(im.size)
ink=Image.composite(Image.new('RGBA',im.size,'#8b5cf6'),Image.new('RGBA',im.size,'#5e6ad2'),grad)
im.paste(ink,mask=mask.filter(ImageFilter.GaussianBlur(65)).point(lambda v:v*.42))
im.paste(ink,mask=mask)
im=im.resize((256,256),Image.Resampling.LANCZOS)
im.save(out/'icon.png')
im.save(out/'icon.ico',sizes=[(n,n) for n in (16,32,48,64,128,256)])
R=44100
sin=np.sin
songs=[
('01_Midnight_Linear',96,[(42,57,61,64,68),(38,57,61,64,66),(45,56,59,61,64),(40,56,59,62,66)], [3,2,1,4,3,1]),
('02_Indigo_Pulse',95,[(36,55,59,62,64),(40,55,59,62,66),(43,57,59,62,67),(38,54,57,60,64)], [2,4,3,1,2,3]),
('03_Velvet_Horizon',72,[(41,57,60,64,67),(40,55,59,62,67),(45,55,60,64,71)], [4,2,3,1,2,1])]
for k,(name,bpm,chords,motif) in enumerate(songs):
 b=60/bpm
 N=round(8*len(chords)*b*R)
 mix=np.zeros((N,2))
 rng=np.random.default_rng(42+k)
 def play(start,length,n,vol,pan,kind):
  j=round(start*b*R)
  a=mix[j:j+round(length*b*R)]
  t=np.arange(len(a))/R
  x=2*np.pi*440*2**((n-69)/12)*t
  att,rel=.004,.04
  if kind=='pad':
   att,rel=.32,.76
   z=(sin(x)+.65*sin(x*1.003)+.26*sin(2*x)+.12*sin(3*x))*(.8+.2*sin(t*3+n))
  elif kind=='key':
   z=(sin(x+.55*sin(2*x)*np.exp(-6*t))+.17*sin(2.003*x))*np.exp(-t*[3,5,2.7][k])
   att,rel=.012,.19
  elif kind=='bass':
   z=(sin(x)+.28*sin(2*x)+.09*sin(3*x))*np.exp(-1.35*t)
   att,rel=.02,.11
  elif kind=='kick':
   z=sin(310*t+14*(1-np.exp(-36*t)))*np.exp(-10*t)
  else:
   noise=rng.standard_normal(len(t))
   z=(np.diff(noise,prepend=0) if kind=='hat' else noise+.8*sin(1170*t))*np.exp(-t*(49 if kind=='hat' else 24))
  env=np.minimum(1,t/att)*np.clip((length*b-t)/rel,0,1)
  a[:]+=(vol*z*env)[:,None]*np.sqrt([1-pan,1+pan])
 for bar in range(N//round(4*b*R)+1):
  u=4*bar
  if u>=len(chords)*8:break
  c=chords[bar%len(chords)]
  for i,n in enumerate(c[1:]):play(u+i*.026,5.1,n,.072,[-.48,.43,-.25,.27][i],'pad')
  for p in [[0,2.5],[0,1.5,2.75],[0,2.33]][k]:play(u+p,1.45,c[0]+(12 if p>2 and bar%2 else 0),.34,0,'bass')
  for p in [[0,2],[0,1.75,2.5],[0,2.66]][k]:play(u+p,.6,36,.29,0,'kick')
  for p in [1,3]:play(u+p,.32,36,.055,.12,'snare')
  for i in range(8):play(u+i*.5+(i%2)*[0,.025,.085][k],.19,36,.014 if i%2 else .006,(-1)**i*.42,'hat')
  for i,p in enumerate([[.5,1.5,3],[.25,.75,1.5,2.5,3.25],[.58,1.55,3.08]][k]):
   n=c[motif[(i+bar*3)%6]]+(12 if k!=2 or i==0 else 0)
   if bar==len(chords)*2-1 and i>1:break
   play(u+p,1.8,n,.15,.23,'key')
   play(u+p+.75,1.4,n,.046,-.55,'key')
 t=np.arange(N)/R
 mix*=np.minimum(1,np.minimum(t/.19,(t[-1]-t)/1.28))[:,None]
 pcm=np.rint(mix*(27800/np.max(abs(mix)))).astype('<i2')
 with wave.open(str(out/'demo'/(name+'.wav')),'wb') as w:
  w.setparams((2,2,R,0,'NONE','not compressed'))
  w.writeframes(pcm.tobytes())
