# Converts an X window dump (xwd, 24/32-bit ZPixmap) to PNG with the standard library only.
import struct, sys, zlib
for src in sys.argv[1:]:
    d = open(src, 'rb').read()
    h = struct.unpack('>25I', d[:100])
    hs, _, fmt, depth, w, ht, _, border, _, _, _, bpp, bpl, vclass, rm, gm, bm, _, _, ncol = h[:20]
    off = hs + ncol * 12
    msb = h[7] == 1
    rows = []
    B = bpp // 8
    for y in range(ht):
        row = d[off + y * bpl: off + y * bpl + w * B]
        if B == 4:
            if msb: r, g, b = row[1::4], row[2::4], row[3::4]
            else: r, g, b = row[2::4], row[1::4], row[0::4]
        else:
            if msb: r, g, b = row[0::3], row[1::3], row[2::3]
            else: r, g, b = row[2::3], row[1::3], row[0::3]
        out = bytearray(w * 3); out[0::3] = r; out[1::3] = g; out[2::3] = b
        rows.append(b'\0' + bytes(out))
    def ch(t, c): return struct.pack('>I', len(c)) + t + c + struct.pack('>I', zlib.crc32(t + c))
    png = b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, ht, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(b''.join(rows), 9)) + ch(b'IEND', b'')
    open(src[:-4] + '.png', 'wb').write(png)
