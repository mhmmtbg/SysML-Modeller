#!/usr/bin/env python3
"""Windows kaynak dosyası (.syso) üretir: simge, sürüm bilgisi, uygulama bildirimi (yüksek DPI, uzun yol, yönetici yetkisi istemez).
Go derleyicisi desktop/rsrc_windows_amd64.syso dosyasını exe'ye kendiliğinden bağlar. Dış araç gerekmez.
  python3 tools/kaynak.py 1.58.0      (simge değiştiyse önce: python3 tools/kaynak.py --simge   → Pillow gerekir)"""
import os, struct, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICO, OUT = os.path.join(R, 'assets/icon.ico'), os.path.join(R, 'desktop/rsrc_windows_amd64.syso')
AD = 'SysML Modelleyici'
MANIFEST = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
<assemblyIdentity type="win32" name="mhmmtbg.SysMLModelleyici" version="%s" processorArchitecture="amd64"/>
<dependency><dependentAssembly><assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/></dependentAssembly></dependency>
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
<application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings>
<dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
<dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2, PerMonitor</dpiAwareness>
<longPathAware xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">true</longPathAware>
</windowsSettings></application>
</assembly>'''

def simge():
    from PIL import Image
    import io
    im = Image.open(os.path.join(R, 'assets/icon.png')).convert('RGBA'); L = []
    for n, bmp in [(16, 1), (20, 1), (24, 1), (32, 1), (40, 1), (48, 1), (64, 1), (256, 0)]:
        b = io.BytesIO(); im.resize((n, n), Image.LANCZOS).save(b, 'ICO', sizes=[(n, n)], **({'bitmap_format': 'bmp'} if bmp else {}))
        b = b.getvalue(); size, off = struct.unpack('<II', b[14:22]); L.append((b[6:14], b[off:off + size]))
    out, off = struct.pack('<HHH', 0, 1, len(L)), 6 + 16 * len(L)
    for h, d in L: out += h + struct.pack('<II', len(d), off); off += len(d)
    open(ICO, 'wb').write(out + b''.join(d for _, d in L)); print('assets/icon.ico yazıldı')

pad4 = lambda b: b + b'\0' * (-len(b) % 4)
def ver_node(key, val=b'', kids=(), text=False):
    k = pad4(b'\0' * 6 + (key + '\0').encode('utf-16le')); body = k + val
    for c in kids: body = pad4(body) + c
    return struct.pack('<HHH', len(body), len(val) // 2 if text else len(val), 1 if text else 0) + body[6:]
def version_info(v):
    a = (list(map(int, v.split('.'))) + [0, 0, 0, 0])[:4]; n = (a[0] << 16 | a[1], a[2] << 16 | a[3])
    fixed = struct.pack('<13I', 0xFEEF04BD, 0x10000, *n, *n, 0x3F, 0, 0x40004, 1, 0, 0, 0)
    S = {'CompanyName': 'Muhammet Bağ', 'FileDescription': AD, 'FileVersion': v, 'InternalName': 'SysMLModelleyici', 'LegalCopyright': '© Muhammet Bağ', 'OriginalFilename': 'SysMLModelleyici.exe', 'ProductName': AD, 'ProductVersion': v}
    st = ver_node('StringFileInfo', kids=[ver_node('041F04B0', kids=[ver_node(k, (x + '\0').encode('utf-16le'), text=True) for k, x in S.items()])])
    return ver_node('VS_VERSION_INFO', fixed, [st, ver_node('VarFileInfo', kids=[ver_node('Translation', struct.pack('<HH', 0x041F, 0x04B0))])])

def syso(v):
    ico = open(ICO, 'rb').read(); n = struct.unpack('<H', ico[4:6])[0]; res = {3: {}, 14: {}, 16: {1: version_info(v)}, 24: {1: (MANIFEST % '.'.join((v.split('.') + ['0'] * 4)[:4])).encode('utf-8')}}
    grp = ico[:6]
    for i in range(n):
        e = ico[6 + 16 * i:22 + 16 * i]; size, off = struct.unpack('<II', e[8:]); res[3][i + 1] = ico[off:off + size]; grp += e[:12] + struct.pack('<H', i + 1)
    res[14][1] = grp
    # dizin ağacı: tür → ad → dil → veri girişi → veri
    leaves = [(t, i, d) for t in sorted(res) for i, d in sorted(res[t].items())]
    hdr = lambda k: struct.pack('<IIHHHH', 0, 0, 0, 0, 0, k)
    p_type = 16 + 8 * len(res); p_lang = p_type + sum(16 + 8 * len(res[t]) for t in res); p_ent = p_lang + 24 * len(leaves); p_dat = p_ent + 16 * len(leaves)
    root, names, langs, ents, data, rel = hdr(len(res)), b'', b'', b'', b'', []
    li = 0
    for t in sorted(res):
        root += struct.pack('<II', t, 0x80000000 | (p_type + len(names))); names += hdr(len(res[t]))
        for i in sorted(res[t]):
            names += struct.pack('<II', i, 0x80000000 | (p_lang + 24 * li)); li += 1
    for k, (t, i, d) in enumerate(leaves):
        langs += hdr(1) + struct.pack('<II', 0x409 if t == 24 else 0x41F, p_ent + 16 * k)
        rel.append(p_ent + 16 * k); ents += struct.pack('<IIII', p_dat + len(data), len(d), 0, 0); data += d + b'\0' * (-len(d) % 8)
    sec = root + names + langs + ents + data; p_raw = 60; p_rel = p_raw + len(sec); p_sym = p_rel + 10 * len(rel)
    out = struct.pack('<HHIIIHH', 0x8664, 1, 0, p_sym, 1, 0, 0) + b'.rsrc\0\0\0' + struct.pack('<IIIIIIHHI', 0, 0, len(sec), p_raw, p_rel, 0, len(rel), 0, 0x40000040)
    out += sec + b''.join(struct.pack('<IIH', r, 0, 3) for r in rel) + b'.rsrc\0\0\0' + struct.pack('<IhHBB', 0, 1, 0, 3, 0) + struct.pack('<I', 4)
    open(OUT, 'wb').write(out); print('desktop/rsrc_windows_amd64.syso yazıldı:', len(out), 'bayt, sürüm', v)

if __name__ == '__main__':
    if '--simge' in sys.argv: simge()
    else: syso(sys.argv[1])
