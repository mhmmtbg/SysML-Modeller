/* ================= v1.58: MASAÜSTÜ BÜTÜNLEŞMESİ, DOSYA BIRAKMA, HAKKINDA ================= */
let SHELL = null; /* {version, mode:'kurulu'|'tasinabilir', webview, dir} */
/* ---------- kapanış: kabuk sorar, sayfa bekleyen kaydı yazıp yanıt verir ---------- */
window.__closeReq = async () => {
  try { const a = document.activeElement; if(a && a !== document.body && a.blur) a.blur(); await new Promise(r => setTimeout(r, 0)); await nativePersist(); } catch(e){ appErr('kapanış', e); }
  window.nativeCloseReply(1, dirty, curPath ? baseName(curPath) : E(M.rootId).name);
};
window.__closeSave = async () => {
  try { await saveJSON(false); await nativePersist(); } catch(e){ appErr('kapanışta kayıt', e); }
  window.nativeCloseReply(2, dirty, '');
};
/* ---------- son dosyalar ve pencereler ---------- */
async function openPath(p){
  if(await window.nativeActivate(p)) return true;
  if(dirty && !confirm('Kaydedilmemiş değişiklikler var. Yine de başka bir model açılsın mı?')) return false;
  const r = await window.nativeRead(p);
  if(r.error){ toast('Açılamadı: ' + r.error); if(confirm(`${p}\n\nAçılamadı: ${r.error}\n\nSon dosyalar listesinden çıkarılsın mı?`)) await window.nativeRecentRemove(p); return false; }
  return openText(r.text, p);
}
const shortDir = p => { const d = String(p).split(/[\\/]/).slice(0, -1); return d.length > 4 ? d.slice(0, 2).join('\\') + '\\…\\' + d.slice(-2).join('\\') : d.join('\\'); };
async function fileMenu(){
  if(!hasNat('nativeRecent')) return;
  const b = document.querySelector('[data-act="fileMenu"]').getBoundingClientRect(); let L = [];
  try { L = await window.nativeRecent(''); } catch(e){ appErr('nativeRecent', e); }
  const it = [{h:'Son dosyalar'}];
  L.forEach(p => it.push({t:baseName(p) + '  —  ' + shortDir(p), f:() => openPath(p)}));
  if(!L.length) it.push({t:'Henüz dosya açılmadı', dis:true, f(){}});
  it.push('-', {t:'Yeni pencere', f:() => window.nativeNewWindow('').catch(e => toast('Pencere açılamadı: ' + e))},
    {t:'Dosyayı klasöründe göster', dis:!curPath, f:() => window.nativeReveal(curPath).catch(e => toast('Klasör açılamadı: ' + e))},
    {t:'Son dosyalar listesini temizle', dis:!L.length, f:() => window.nativeRecentRemove('').catch(e => appErr('nativeRecentRemove', e))});
  menu(b.left, b.bottom + 4, it);
}
ACT.fileMenu = () => setTimeout(fileMenu, 0);
/* ---------- pencereye dosya bırakma: sayfa dosyaya gitmez, model açılır ---------- */
const DROP_OPEN = /\.(sysml|json|html?)$/i;
async function dropFile(f){
  if(!f) return;
  if(!DROP_OPEN.test(f.name)) return toast(`${f.name}: bırakarak yalnız model dosyaları (.sysml, .json, .html) açılır; diğer biçimler için Araçlar ve Gereksinimler menülerindeki içe aktarmayı kullanın`);
  if(NATIVE && dirty && !confirm('Kaydedilmemiş değişiklikler var. Yine de başka bir model açılsın mı?')) return;
  const txt = await f.text();
  if(openText(txt, '') && NATIVE) toast('Model kopya olarak açıldı — aynı dosyaya kaydetmek için Aç ile açın veya Kaydet ile yerini seçin');
}
{
  const isFile = ev => ev.dataTransfer && [...(ev.dataTransfer.types || [])].includes('Files');
  window.addEventListener('dragover', ev => { if(isFile(ev)){ ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'copy'; } }, true);
  window.addEventListener('drop', ev => { if(isFile(ev)){ ev.preventDefault(); ev.stopPropagation(); dropFile(ev.dataTransfer.files[0]).catch(e => { appErr('drop', e); toast('Dosya okunamadı'); }); } }, true);
}
/* ---------- hakkında ---------- */
function aboutDialog(){
  const box = $('#modalBox'); box.style.width = 'min(560px, 94vw)'; box.style.maxWidth = 'none'; box.onchange = null;
  const mode = !NATIVE ? 'Tarayıcı (HTML)' : SHELL && SHELL.mode === 'kurulu' ? 'Masaüstü — kurulu' : 'Masaüstü — taşınabilir';
  const rows = [['Sürüm', APP_VER], ['Çalışma biçimi', mode]];
  if(SHELL) rows.push(['Görüntüleme bileşeni (WebView2)', SHELL.webview || '—'], ['Ayar ve kurtarma klasörü', SHELL.dir]);
  box.innerHTML = `<h2>SysML Modelleyici</h2><table class="rt fmt"><tbody>${rows.map(([k, v]) => `<tr><td style="width:44%">${esc(k)}</td><td><span${k === 'Çalışma biçimi' ? '' : ' class="noi18n"'}>${esc(v)}</span></td></tr>`).join('')}</tbody></table>
    <p class="muted">Uygulama çevrimdışı çalışır; model ve ayarlar bu bilgisayarda kalır.</p>
    <p style="text-align:right;margin:12px 0 0">${SHELL ? '<button class="pbtn" id="abDir">Klasörü aç</button> ' : ''}<button class="pbtn" data-mclose>Kapat</button></p>`;
  box.onclick = ev => { if(ev.target.id === 'abDir') window.nativeReveal('').catch(e => toast('Klasör açılamadı: ' + e)); };
  $('#modal').style.display = 'flex';
}
HOOKS.menu.tools.push(r => r.push({t:'Hakkında…', f:aboutDialog}));
/* ---------- açılış ---------- */
BOOT_HOOKS.push(info => {
  if(!info || !info.native) return; SHELL = info.shell || null;
  const R = info.recovered || [];
  if(R.length){
    recoverNote(`Önceki oturumlardan kaydedilmemiş ${R.length} model yedeklendi: ${R.map(baseName).join(', ')}`, null);
    const n = $('#recNote'); if(n && hasNat('nativeReveal')) n.querySelector('[data-rn="list"]').outerHTML = '<a class="lnk" data-rn="show" tabindex="0">Klasörde göster</a>';
    if(n){ const old = n.onclick; n.onclick = ev => { if(ev.target.closest('[data-rn="show"]')) window.nativeReveal(R[0]).catch(e => toast('Klasör açılamadı: ' + e)); else return old(ev); }; }
  }
  if(info.error) toast('Açılamadı: ' + info.error);
});
