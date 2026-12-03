# Rewrites the header durations of an ffmpeg empty_moov fragmented MP4 so they match the
# defect seen in the owner's Samsung file: mvhd duration 0, each tkhd/mdhd claiming only
# the first fragment (3.397 s in the Samsung file). Media data is untouched.
import struct,sys
src,dst,first_ms=sys.argv[1],sys.argv[2],int(sys.argv[3])
d=bytearray(open(src,'rb').read())
def walk(o,e,ts):
    while o<e:
        sz,t=struct.unpack('>I4s',d[o:o+8]); t=t.decode('latin1'); v=d[o+8]
        if t=='mvhd': assert v==0; struct.pack_into('>I',d,o+24,0)
        if t=='tkhd': assert v==0; struct.pack_into('>I',d,o+28,first_ms)
        if t=='mdhd':
            assert v==0; scale=struct.unpack('>I',d[o+20:o+24])[0]; struct.pack_into('>I',d,o+24,first_ms*scale//1000)
        if t in('moov','trak','mdia'): walk(o+8,o+sz,ts)
        o+=sz
walk(0,len(d),None); open(dst,'wb').write(d)
