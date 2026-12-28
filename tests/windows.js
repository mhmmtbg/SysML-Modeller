/* Kurulum paketi ve masaüstü kabuğu — gerçek Windows'ta uçtan uca deneme.
   node tests/windows.js   (önce: python tools/paket.py --kurulum)
   Kurar, uygulamayı WebView2 içinde sürer, pencereleri ve iletişim kutularını gerçekten kullanır, kaldırır.
   DİKKAT: geçerli kullanıcının uygulama verisini ve kurulumunu değiştirir; CI makinesi içindir. */
'use strict';
const { chromium } = require('playwright'), { execFileSync, spawn, spawnSync } = require('child_process'), fs = require('fs'), path = require('path'), http = require('http');
const R = path.join(__dirname, '..'), DIST = path.join(R, 'dist'), SHOT = path.join(R, 'dist', 'ekran'); fs.mkdirSync(SHOT, { recursive: true });
const VER = fs.readFileSync(path.join(R, 'src/js/000-core.js'), 'utf8').match(/APP_VER = '([\d.]+)'/)[1], SETUP = path.join(DIST, `SysMLModelleyici-Kurulum-${VER}.exe`), PORTABLE = path.join(DIST, 'SysMLModelleyici.exe');
const LA = process.env.LOCALAPPDATA, DATA = path.join(LA, 'SysMLModelleyici'), APP = path.join(LA, 'Programs', 'SysML Modelleyici'), EXE = path.join(APP, 'SysMLModelleyici.exe'), WORK = path.join(process.env.TEMP, 'sysml deneme ğüş'); fs.rmSync(WORK, { recursive: true, force: true }); fs.mkdirSync(WORK, { recursive: true });
process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9333';
const wait = ms => new Promise(r => setTimeout(r, ms)), res = [];
const ok = (n, c, i) => { res.push(!!c); console.log((c ? '  ✓ ' : '  ✗ ') + n + (i !== undefined ? '  — ' + (typeof i === 'string' ? i : JSON.stringify(i)) : '')); };
const ps = (...a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'win.ps1'), ...a], { encoding: 'utf8' }).trim();
const lines = s => s ? s.split(/\r?\n/).filter(Boolean) : [];
const wins = () => lines(ps('pencereler')).map(l => { const [h, pid, ...t] = l.split('|'); return { h, pid, t: t.join('|') }; });
const boxes = () => lines(ps('kutular')).map(l => { const [h, pid, t, ...k] = l.split('|'); return { h, pid, t, k: k.join('|') }; });
const until = async (f, ms = 20000) => { const t = Date.now(); for (;;) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t > ms) return null; await wait(250); } };
const shot = n => { try { ps('ekran', path.join(SHOT, n + '.png')); } catch (e) { console.log('  ekran görüntüsü alınamadı: ' + e.message.split('\n')[0]); } };
const regq = (k, v) => { const r = spawnSync('reg', ['query', k, ...(v === undefined ? ['/ve'] : ['/v', v])], { encoding: 'latin1' }); return r.status === 0 ? r.stdout : ''; };
const alive = () => !/INFO:/.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq SysMLModelleyici.exe', '/NH'], { encoding: 'latin1' }));
let br = null;
async function pages() { if (br) { try { await br.close(); } catch (e) { } br = null; } br = await until(() => chromium.connectOverCDP('http://127.0.0.1:9333'), 30000); if (!br) throw new Error('WebView2 hata ayıklama kapısı açılmadı'); return br.contexts().flatMap(c => c.pages()).filter(p => /^http:\/\/127/.test(p.url())); }
const ready = p => until(() => p.evaluate(() => typeof M !== 'undefined' && !!M && !!SHELL), 20000);
function start(exe, ...a) { const c = spawn(exe, a, { detached: true, stdio: 'ignore' }); c.unref(); return c; }
async function open(exe, ...a) { start(exe, ...a); await until(() => wins().length); const p = (await until(async () => { const l = await pages(); return l.length ? l : null; }, 40000)); await ready(p[0]); return p[0]; }
async function quit() { for (const w of wins()) ps('kapat', w.h); if (!(await until(() => !alive(), 6000))) { for (const b of boxes()) if (b.t === 'SysML Modelleyici') ps('komut', b.h, '7'); await until(() => !alive(), 10000); } if (br) { try { await br.close(); } catch (e) { } br = null; } await wait(800); }
const change = (p, name) => p.evaluate(n => { snap(); E(M.rootId).name = n; afterChange(); }, name);
const nameOf = f => { try { const m = JSON.parse(fs.readFileSync(f, 'utf8')); return m.els[m.rootId].name; } catch (e) { return null; } };
const setup = (...a) => spawnSync(SETUP, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/LOG=' + path.join(DIST, 'kurulum.log'), ...a], { timeout: 180000 }).status;

(async () => {
  console.log('1) Sessiz kurulum');
  ok('kurulum yönetici yetkisi istemeden tamamlanır', setup('/CURRENTUSER', '/LANG=tr') === 0 && fs.existsSync(EXE));
  ok('dosyalar, Başlat menüsü, kaldırma kaydı ve .sysml ilişkisi', ['Kullanim-Kilavuzu.html', 'unins000.exe'].every(f => fs.existsSync(path.join(APP, f))) && fs.existsSync(path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/SysML Modelleyici.lnk')) && /SysMLModelleyici\.Model/.test(regq('HKCU\\Software\\Classes\\.sysml')) && new RegExp(VER.replace(/\./g, '\\.')).test(regq('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{6E4C6C0F-2B0B-4B7E-9C39-5B1D0F6A5A58}_is1', 'DisplayVersion')));

  console.log('2) İlk açılış');
  let p = await open(EXE);
  const s0 = await p.evaluate(() => ({ sh: SHELL, v: APP_VER, native: NATIVE, dirty, n: Object.keys(M.els).length, svg: !!document.querySelector('#vp rect'), err: (window.APP_ERRS || []).length }));
  ok('uygulama WebView2 içinde açılır, kurulu sürüm olarak tanınır, hata yok', s0.native && s0.sh.mode === 'kurulu' && s0.sh.version === VER && s0.v === VER && s0.sh.webview && s0.n > 100 && s0.svg && !s0.dirty && !s0.err, s0);
  await wait(500); shot('1-ilk-acilis');
  let w = wins()[0]; ok('pencere başlığı ve ekran ölçeğine duyarlılık (PerMonitorV2)', /SysML Modelleyici$/.test(w.t) && ps('dpi', w.h) === 'True', w.t);
  const nav = await p.evaluate(async () => { const u = location.href; location.href = 'file:///C:/Windows/win.ini'; await new Promise(r => setTimeout(r, 700)); return location.href === u && !!M; });
  ok('sayfa dışına gidiş engellenir', nav);
  const url = new URL(p.url()), get = h => new Promise(r => http.get({ host: '127.0.0.1', port: url.port, path: '/', headers: h }, x => { x.resume(); r(x.statusCode); }));
  ok('yerel sunucu yabancı ana makine adını reddeder', await get({}) === 200 && await get({ Host: 'kotu.example' }) === 404);
  ps('tus', w.h, '{F5}'); await wait(1200); ok('F5 sayfayı yenilemez', await p.evaluate(() => { const v = !window.__f5; window.__f5 = 1; return v; }) && (ps('tus', w.h, '{F5}'), await wait(1200), await p.evaluate(() => window.__f5 === 1)));

  console.log('3) Ayarların ve pencerenin hatırlanması');
  await p.evaluate(() => { localStorage.setItem('sysml-user', 'Deneme Kullanıcısı'); document.querySelector('[data-act="theme"]').click(); }); ps('tasi', w.h, '60,40,900,620'); await wait(600); const yer = ps('yer', w.h);
  await quit(); ok('değişiklik yokken soru sormadan kapanır', !alive());
  p = await open(EXE); w = wins()[0];
  const s1 = await p.evaluate(() => ({ user: localStorage.getItem('sysml-user'), theme: localStorage.getItem('sysml-theme') })); ok('ayarlar ve pencere yeri korunur', s1.user === 'Deneme Kullanıcısı' && s1.theme === 'dark' && ps('yer', w.h) === yer, { ...s1, yer, sonra: ps('yer', w.h) }); shot('2-karanlik');
  await p.evaluate(() => document.querySelector('[data-act="theme"]').click());

  console.log('4) Windows dosya pencereleri');
  const A = path.join(WORK, 'Model A.sysml'), B = path.join(WORK, 'Model B.sysml');
  await change(p, 'Model A'); p.evaluate(() => { saveJSON(true); }).catch(() => { }); let box = await until(() => boxes().find(b => b.pid === w.pid)); ok('Farklı kaydet penceresi açılır', !!box, box && box.t); shot('3-farkli-kaydet');
  if (box) ps('yaz', box.h, A.replace(/[+^%~(){}[\]]/g, '{$&}')); await until(() => fs.existsSync(A)); await wait(500);
  ok('seçilen yere kaydeder', nameOf(A) === 'Model A' && await p.evaluate(() => !dirty && /Model A\.sysml$/.test(curPath)));
  fs.writeFileSync(B, fs.readFileSync(A, 'utf8').replace('"name": "Model A"', '"name": "Model B"'));
  p.evaluate(() => { openFile(); }).catch(() => { }); box = await until(() => boxes().find(b => b.pid === w.pid)); if (box) ps('yaz', box.h, B.replace(/[+^%~(){}[\]]/g, '{$&}')); ok('Aç penceresiyle model açılır', await until(() => p.evaluate(() => E(M.rootId).name === 'Model B' && /Model B/.test(curPath)), 8000));

  console.log('5) Kapanış onayı');
  await change(p, 'Model B2'); await wait(200); ps('kapat', w.h); box = await until(() => boxes().find(b => b.t === 'SysML Modelleyici')); ok('kaydedilmemiş değişiklikte sorar', box && /Model B\.sysml/.test(box.k), box && box.k); shot('4-kapanis');
  if (box) ps('komut', box.h, '2'); await wait(700); ok('İptal: pencere açık kalır', wins().length === 1 && nameOf(B) === 'Model B');
  ps('kapat', w.h); box = await until(() => boxes().find(b => b.t === 'SysML Modelleyici')); if (box) ps('komut', box.h, '6'); ok('Evet: kaydeder ve kapanır', await until(() => !alive()) && nameOf(B) === 'Model B2'); await quit();
  ok('kilit ve oturum artığı kalmaz', !fs.existsSync(B + '.lock') && !fs.readdirSync(path.join(DATA, 'oturum')).length);

  console.log('6) Çift tıklama, tek pencere, ikinci dosya');
  execFileSync('cmd', ['/c', 'start', '', A]); await until(() => wins().length); p = (await until(async () => { const l = await pages(); return l.length ? l : null; }, 40000))[0]; await ready(p);
  ok('.sysml dosyasına çift tıklama modeli açar', await p.evaluate(() => /Model A\.sysml$/.test(curPath) && E(M.rootId).name === 'Model A' && !dirty));
  start(EXE, A); await wait(2500); start(EXE); await wait(2500); ok('aynı dosya ve dosyasız açılış var olan pencereye gider', wins().length === 1);
  start(EXE, B); await until(() => wins().length === 2, 20000); await wait(2500); let L = await pages(); const curs = []; for (const x of L) { await ready(x); curs.push(await x.evaluate(() => baseName(curPath) + ':' + E(M.rootId).name)); }
  ok('başka dosya ayrı pencerede açılır, oturumlar karışmaz', curs.sort().join() === 'Model A.sysml:Model A,Model B.sysml:Model B2', curs);
  ok('uygulama açıkken kurulum dosyalara dokunmaz', setup('/CURRENTUSER') !== 0 && wins().length === 2);
  const pa = L[(await Promise.all(L.map(x => x.evaluate(() => /Model A/.test(curPath))))).indexOf(true)];
  fs.writeFileSync(A, fs.readFileSync(A, 'utf8') + '\n'); let sordu = ''; pa.on('dialog', d => { sordu = d.message(); d.dismiss(); }); await change(pa, 'Model A2'); await pa.evaluate(() => saveJSON(false)); ok('dosya dışarıda değiştiyse üzerine yazmadan sorar', /başka bir kullanıcı/.test(sordu) && nameOf(A) === 'Model A');

  console.log('7) Çökme ve kurtarma');
  await wait(1200); const b4 = wins().length; pa.on('crash', () => { }); const cdp = await pa.context().newCDPSession(pa); cdp.send('Page.crash').catch(() => { }); await wait(4000);
  L = await pages(); const kurt = []; for (const x of L) { await ready(x); kurt.push(await x.evaluate(() => E(M.rootId).name + ':' + dirty)); } ok('görüntüleyici çökerse pencere kaldığı yerden sürer', b4 === 2 && wins().length === 2 && kurt.includes('Model A2:true'), kurt);
  execFileSync('taskkill', ['/F', '/IM', 'SysMLModelleyici.exe']); await until(() => !alive()); try { await br.close(); } catch (e) { } br = null; await wait(2500);
  p = await open(EXE); await wait(800); const k = await p.evaluate(() => ({ ad: E(M.rootId).name, dirty, p: baseName(curPath), not: (document.querySelector('#recNote') || {}).textContent })); ok('uygulama zorla kapatılırsa kaydedilmemiş iş geri gelir', k.ad === 'Model A2' && k.dirty && k.p === 'Model A.sysml' && /kurtarıldı/.test(k.not || ''), k); shot('5-kurtarma');
  p.on('dialog', d => d.accept()); await p.evaluate(() => saveJSON(false)); await wait(400); ok('kurtarılan model kaydedilir', nameOf(A) === 'Model A2');
  fs.chmodSync(A, 0o444); await change(p, 'Model A3'); await p.evaluate(() => saveJSON(false)); const tst = await p.evaluate(() => document.querySelector('#toast').textContent + '|' + dirty); fs.chmodSync(A, 0o666); ok('salt okunur dosyada anlaşılır ileti, iş kaybolmaz', /salt okunur/.test(tst) && /true$/.test(tst), tst);
  await p.evaluate(() => saveJSON(false));
  await p.evaluate(() => { const d = Object.values(M.els).find(e => e.kind === 'Diagram' && e.shapes.length); printDiagram(d); }); const hedef = await until(() => new Promise(r => http.get('http://127.0.0.1:9333/json/list', x => { let t = ''; x.on('data', c => t += c); x.on('end', () => r(JSON.parse(t).map(y => y.type + ' ' + y.url).find(y => /:\/\/print/.test(y)))); }).on('error', () => r(null))), 10000); ok('Yazdır, Windows yazdırma önizlemesini açar', hedef, hedef); await wait(1500); shot('6-yazdir'); ps('tus', wins()[0].h, '{ESC}'); await wait(800);
  const son = await p.evaluate(() => window.nativeRecent('')); ok('son dosyalar listesi', son.length === 2 && /Model A/.test(son[0]), son.map(x => path.basename(x)));
  await quit();

  console.log('8) Üzerine kurulum, taşınabilir sürüm, kaldırma');
  ok('üzerine kurulum', setup('/CURRENTUSER') === 0 && fs.existsSync(EXE));
  p = await open(PORTABLE); ok('taşınabilir sürüm aynı ayar ve son dosyayla açılır', await p.evaluate(() => SHELL.mode === 'tasinabilir' && localStorage.getItem('sysml-user') === 'Deneme Kullanıcısı' && baseName(curPath) === 'Model A.sysml')); await quit();
  spawnSync(path.join(APP, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 120000 }); await until(() => !fs.existsSync(EXE), 30000); await wait(1500);
  ok('kaldırma: program ve ilişki silinir, modeller ve ayarlar kalır', !fs.existsSync(EXE) && !/SysMLModelleyici/.test(regq('HKCU\\Software\\Classes\\.sysml')) && !regq('HKCU\\Software\\Classes\\SysMLModelleyici.Model') && fs.existsSync(A) && fs.existsSync(path.join(DATA, 'ayarlar.json')));
})().catch(e => { ok('beklenmeyen hata: ' + (e.stack || e), false); shot('hata'); }).finally(async () => {
  try { console.log('\nGünlük:\n' + fs.readFileSync(path.join(DATA, 'gunluk.txt'), 'utf8').split('\n').slice(-40).join('\n')); const c = fs.readFileSync(path.join(DATA, 'cokme.txt'), 'utf8'); if (c) console.log('Çökme kaydı:\n' + c.slice(0, 4000)); } catch (e) { }
  const f = res.filter(x => !x).length; console.log(`\nWindows denemesi: ${res.length - f}/${res.length} geçti`); spawnSync('taskkill', ['/F', '/IM', 'SysMLModelleyici.exe']); process.exit(f ? 1 : 0);
});
