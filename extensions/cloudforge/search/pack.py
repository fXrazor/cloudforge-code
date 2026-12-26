# Packs the published weights: 4 bits a value, one scale for each column and one for each word.
import json,struct,array,sys
src,out=sys.argv[1:3]
f=open(src+'/model.safetensors','rb'); n=struct.unpack('<Q',f.read(8))[0]; f.read(n); a=array.array('f'); a.frombytes(f.read())
v=json.load(open(src+'/tokenizer.json'))['model']['vocab']; words=[None]*len(v)
for w,i in v.items(): words[i]=w
dim=256; assert len(a)==len(words)*dim
columns=array.array('f',[(sum(a[r*dim+c]**2 for r in range(len(words)))/len(words))**.5 or 1 for c in range(dim)])
scales=array.array('f'); body=bytearray()
for r in range(len(words)):
    row=[x/c for x,c in zip(a[r*dim:(r+1)*dim],columns)]
    # The step that loses least: large values may be cut off.
    rms=(sum(x*x for x in row)/dim)**.5 or 1; best=None
    for step in (.3,.36,.42,.5):
        s=rms*step; q=[max(-7,min(7,round(x/s))) for x in row]; lost=sum((x-y*s)**2 for x,y in zip(row,q))
        if best is None or lost<best[0]: best=(lost,s,q)
    _,s,q=best; scales.append(s); q=[x+8 for x in q]
    body+=bytes(q[i]|q[i+1]<<4 for i in range(0,dim,2))
vocab='\n'.join(words).encode()
pad=(-(12+len(vocab)))%4; vocab+=b'\n'*pad
open(out,'wb').write(struct.pack('<III',len(words),dim,len(vocab))+vocab+columns.tobytes()+scales.tobytes()+bytes(body))
