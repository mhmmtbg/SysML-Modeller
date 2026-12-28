#!/usr/bin/env python3
"""Masaüstü paketlerini hazırlar (Windows, Linux, macOS):  python3 tools/paket.py [--kurulum]
  dist/SysMLModelleyici.exe               taşınabilir sürüm (kurulu sürümle aynı exe)
  dist/Kullanim-Kilavuzu.html             docs/KULLANIM.md, resimleri gömülü tek dosya (pip: markdown)
  dist/SysMLModelleyici-Kurulum-X.Y.Z.exe --kurulum ile; yalnız Windows'ta, Inno Setup 6 gerekir
Sürüm numarası src/js/000-core.js içindeki APP_VER'den gelir."""
import base64, glob, html, os, re, shutil, subprocess, sys
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); P = lambda *a: os.path.join(R, *a)
rd = lambda p: open(P(p), encoding='utf-8').read()
V = re.search(r"const APP_VER = '([\d.]+)'", rd('src/js/000-core.js')).group(1)
run = lambda c, **k: (print('>', ' '.join(c)), subprocess.run(c, check=True, **k))
os.makedirs(P('dist'), exist_ok=True)

def kilavuz():
    import markdown
    md = markdown.Markdown(extensions=['tables', 'fenced_code', 'toc', 'sane_lists']); body = md.convert(rd('docs/KULLANIM.md'))
    def img(m):
        f = P('docs', m.group(1)); return 'src="data:image/%s;base64,%s"' % (f.rsplit('.', 1)[1], base64.b64encode(open(f, 'rb').read()).decode())
    body = re.sub(r'src="(images/[^"]+)"', img, body)
    css = ('body{font:15px/1.6 "Segoe UI",Arial,sans-serif;color:#1f2a36;margin:0;display:grid;grid-template-columns:300px minmax(0,900px);gap:32px}nav{position:sticky;top:0;height:100vh;overflow:auto;border-right:1px solid #dde3ea;padding:16px;box-sizing:border-box;font-size:13px}'
           'nav ul{list-style:none;padding-left:12px;margin:0}nav>div>ul{padding:0}main{padding:16px 24px 60px 0}a{color:#1f5fa8;text-decoration:none}h1,h2,h3{line-height:1.3}h2{border-bottom:1px solid #dde3ea;padding-bottom:4px;margin-top:36px}'
           'table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #d5dce4;padding:5px 10px;text-align:left;vertical-align:top}th{background:#f3f6f9}code{background:#f3f6f9;padding:1px 4px;font:13px Consolas,monospace}pre code{display:block;padding:10px;overflow:auto}img{max-width:100%;border:1px solid #dde3ea}'
           '@media(max-width:900px){body{display:block;padding:0 16px}nav{position:static;height:auto;border:0}}@media print{nav{display:none}body{display:block}}')
    open(P('dist/Kullanim-Kilavuzu.html'), 'w', encoding='utf-8').write(f'<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>SysML Modelleyici {html.escape(V)} — Kullanım Kılavuzu</title><style>{css}</style></head><body><nav>{md.toc}</nav><main>{body}</main></body></html>')
    print('dist/Kullanim-Kilavuzu.html yazıldı')

def exe():
    run([sys.executable, P('tools/build.py'), '--check']); run([sys.executable, P('tools/kaynak.py'), V])
    shutil.copy(P('app/sysml-modeler.html'), P('desktop/app.html'))
    env = dict(os.environ, GOOS='windows', GOARCH='amd64', CGO_ENABLED='0')
    run(['go', 'build', '-trimpath', '-ldflags', f'-H windowsgui -s -w -X main.version={V}', '-o', P('dist/SysMLModelleyici.exe'), '.'], cwd=P('desktop'), env=env)

def kurulum():
    c = shutil.which('ISCC') or next((x for d in ('ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA') for x in glob.glob(os.path.join(os.environ.get(d, '-'), '**', 'Inno Setup 6', 'ISCC.exe'), recursive=False) + [os.path.join(os.environ.get(d, '-'), 'Inno Setup 6', 'ISCC.exe'), os.path.join(os.environ.get(d, '-'), 'Programs', 'Inno Setup 6', 'ISCC.exe')] if os.path.isfile(x)), None)
    if not c: sys.exit('Inno Setup 6 bulunamadı: https://jrsoftware.org/isdl.php')
    run([c, '/Qp', f'/DSurum={V}', P('desktop/kurulum.iss')])

if __name__ == '__main__':
    exe(); kilavuz()
    if '--kurulum' in sys.argv: kurulum()
    print('Tamamlandı: dist/ — sürüm', V)
