/* ================= v1.56: ARES BÜTÜNLEŞMESİ =================
   Paydaş metni → ARES (yerel LLM) → öneriler → inceleme → izlenebilir gereksinim → geri bildirim.
   İki yol, tek biçim: (1) dosya — kapalı ağdaki bilgisayar için paket kaydedilir, ARES'in çalıştığı makinede işlenir, sonuç geri alınır;
   (2) doğrudan — ARES aynı bilgisayarda çalışıyorsa yerel servise (127.0.0.1) gönderilir. Karşı taraf: ARES deposu, integrations/sysml. */
const ARES_LS = 'sysml-ares';
const aresNet = {get(){ try { return Object.assign({url:'http://127.0.0.1:8765', kod:''}, JSON.parse(localStorage.getItem(ARES_LS) || '{}')); } catch(e){ return {url:'http://127.0.0.1:8765', kod:''}; } }, set(v){ try { localStorage.setItem(ARES_LS, JSON.stringify(Object.assign(aresNet.get(), v))); } catch(e){ appErr('ares.ls', e); } }};
let ARES_JOB = null; /* {id, state, step, steps, seconds, log, uid} — pencere kapansa da sürer */
const aresInput = () => (M.aresInput = M.aresInput || {text:'', useModel:true, options:{subsystems:true, improvements:false}});
async function aresCall(path, opt){
  opt = opt || {}; const n = aresNet.get(); if(!/^[\x21-\x7e]+$/.test(n.kod)){ const e = new Error(n.kod ? 'Eşleştirme kodu yanlış' : 'Eşleştirme kodunu girin (ARES servis penceresinde yazar)'); e.status = 401; throw e; }
  const c = new AbortController(), to = setTimeout(() => c.abort(), opt.timeout || 15000);
  try {
    const r = await fetch(n.url.replace(/\/+$/, '') + path, {method:opt.method || 'GET', headers:Object.assign({'X-Ares-Kod':n.kod}, opt.body ? {'Content-Type':'application/json'} : {}), body:opt.body, signal:c.signal, cache:'no-store'});
    const j = await r.json().catch(() => ({})); if(!r.ok){ const e = new Error(j.error || 'HTTP ' + r.status); e.status = r.status; throw e; } return j;
  } catch(e){ if(e.status) throw e; throw new Error('ARES servisine ulaşılamadı. ARES klasöründe "python -m integrations.sysml --servis" çalışıyor mu?'); }
  finally { clearTimeout(to); }
}
function aresPacket(){ return aresContext({input:aresInput()}); }
function aresSavePacket(){
  const p = aresPacket(); download(new Blob([JSON.stringify(p, null, 1)], {type:'application/json'}), fileSafe(E(M.rootId).name) + ' - ARES paketi.json');
  toast(p.stakeholder.text.trim() ? 'ARES paketi kaydedildi' : 'Paket kaydedildi — paydaş metni boş, ARES türetme için metin ister');
}
async function aresPoll(){
  const J = ARES_JOB; if(!J) return; let fail = 0;
  while(ARES_JOB === J && (J.state === 'sırada' || J.state === 'çalışıyor')){
    await new Promise(r => setTimeout(r, J.every || 2000));
    try { Object.assign(J, await aresCall('/isler/' + J.id)); fail = 0; } catch(e){ if(++fail >= 5 || e.status === 404){ J.state = 'hata'; J.error = e.message; } }
    aresPaint();
  }
  if(ARES_JOB !== J) return;
  if(J.state === 'bitti'){
    try { const s = await aresCall('/isler/' + J.id + '/sonuc', {timeout:60000}); if(J.uid !== M.uid){ J.state = 'hata'; J.error = 'Koşu sürerken başka bir model açıldı; öneriler alınmadı'; J.result = s; }
      else { snap(); const P = aresImportText(s, 'ARES · ' + ((s.run || {}).model || '')); ARES_JOB = null; $('#modal').style.display = 'none'; aresShow(P); } }
    catch(e){ J.state = 'hata'; J.error = e.message; }
  }
  aresPaint();
}
function aresShow(P){ deriveRefresh(); DV.rule = 'ares'; DV.tab = 'oner'; DV.show = 'acik'; DV.setOpen = null; openD('@derive'); toast(`${P.added} yeni ARES önerisi alındı — inceleyip uygun olanları kabul edin`); }
async function aresRun(){
  const inp = aresInput(); if(!inp.text.trim()) return toast('Önce paydaş metnini yazın');
  if(ARES_JOB && /sırada|çalışıyor/.test(ARES_JOB.state)) return toast('Bir ARES koşusu zaten sürüyor');
  try { ARES_JOB = Object.assign(await aresCall('/isler', {method:'POST', body:JSON.stringify(aresPacket()), timeout:30000}), {uid:M.uid}); } catch(e){ toast(e.message); return; }
  aresPaint(); aresPoll();
}
async function aresCancel(){ if(!ARES_JOB) return; try { Object.assign(ARES_JOB, await aresCall('/isler/' + ARES_JOB.id, {method:'DELETE'})); toast('İptal istendi — sıradaki dil modeli çağrısında durur'); } catch(e){ toast(e.message); } aresPaint(); }
function aresJobHTML(){
  const J = ARES_JOB; if(!J) return ''; const run = /sırada|çalışıyor/.test(J.state), pct = J.steps ? Math.round(J.step / J.steps * 100) : 0, s = J.seconds || 0;
  return `<div class="arjob"><b>${run ? (J.state === 'sırada' ? 'Sırada bekliyor' : `Çalışıyor — ${J.step} / ${J.steps || '?'} geçiş`) : J.state === 'iptal' ? 'İptal edildi' : 'Koşu tamamlanamadı'}</b> <span class="muted">${Math.floor(s / 60)} dk ${s % 60} sn</span>${run ? ' <button class="vb" id="arX">İptal et</button>' : ''}
    ${run ? `<div class="cbar"><i style="width:${pct}%"></i></div>` : J.error ? `<div class="tsbad noi18n">${esc(J.error)}</div>` : ''}${(J.log || []).length ? `<pre class="noi18n">${esc((J.log || []).slice(-4).join('\n'))}</pre>` : ''}</div>`;
}
function aresPaint(){ const j = $('#arJob'); if(j) j.innerHTML = aresJobHTML(); renderStatus(); const b = $('#arRun'); if(b) b.disabled = !!(ARES_JOB && /sırada|çalışıyor/.test(ARES_JOB.state)); }
/* durum çubuğu: pencere kapalıyken koşunun ilerlemesi */
STATUS_HOOKS.push(() => {
  let s = $('#arStat'); const J = ARES_JOB; if(!J){ if(s) s.remove(); return; }
  if(!s){ s = document.createElement('a'); s.id = 'arStat'; s.className = 'lnk'; s.tabIndex = 0; $('#status').appendChild(s); }
  const t = /sırada|çalışıyor/.test(J.state) ? `ARES: ${J.step || 0} / ${J.steps || '?'}` : J.state === 'iptal' ? 'ARES: iptal' : 'ARES: hata'; if(s.textContent !== t) s.textContent = t; s.title = 'ARES penceresini aç';
});
$('#status').addEventListener('click', ev => { if(ev.target.closest('#arStat')) aresDialog(); });
function aresDialog(){
  const box = $('#modalBox'), inp = aresInput(), net = aresNet.get(); box.style.width = 'min(860px, 96vw)'; box.style.maxWidth = 'none';
  const cust = [...new Set(allReqs().map(r => String(r.srcText || '').trim()).filter(Boolean))];
  box.innerHTML = `<h2>ARES ile gereksinim türet</h2>
    <p class="muted" style="margin:0 0 8px">Toplantı notu, e-posta, şartname bölümü veya müşteri isterlerini yazın. ARES bunlardan gereksinim önerileri üretir; öneriler türetme sihirbazında incelenir, siz kabul etmeden modele eklenmez.</p>
    <div class="icbar"><button class="pbtn" id="arF">Dosyadan al…</button>${cust.length ? `<button class="pbtn" id="arC">Müşteri isterlerini ekle (${cust.length})</button>` : ''}<span class="muted" id="arN"></span></div>
    <textarea id="arT" class="noi18n" rows="10" style="width:100%;font:inherit;padding:6px 8px;margin-top:6px" placeholder="- Menzil en az 300 km olacak&#10;- Tüm aviyonik MIL-STD-1553B veri yolu kullanacak&#10;- Uçuş sonlandırma sistemi zorunlu"></textarea>
    <div class="arop"><label class="vchk"><input type="checkbox" id="arM"${inp.useModel !== false ? ' checked' : ''}> Modeli bağlam olarak ver (blok, arayüz, çevre adları)</label>
    <label class="vchk" title="ARES'in sabit alt sistem kümesi: itki, güdüm-navigasyon-kontrol, yapısal, aviyonik, uçuş sonlandırma"><input type="checkbox" id="arS"${inp.options.subsystems !== false ? ' checked' : ''}> Füze / roket alt sistemlerine de türet</label>
    <label class="vchk" title="ARES D6 seçenekleri: süreç ifadelerini çıkar, sınır yönünü ve belirsiz sözcükleri işaretle"><input type="checkbox" id="arI"${inp.options.improvements ? ' checked' : ''}> Uzman iyileştirmeleri (deneysel)</label></div>
    <div class="arway"><div><b>Dosya ile</b><p class="muted">ARES başka bir bilgisayardaysa: paketi kaydedin, orada çalıştırın, oluşan öneri dosyasını geri alın.</p><button class="pbtn" id="arP">Paketi kaydet</button> <button class="pbtn" id="arG">Öneri dosyasını al…</button></div>
    <div><b>Doğrudan</b><p class="muted">ARES bu bilgisayarda çalışıyorsa. Adres yalnız bu bilgisayar olabilir; kodu servis penceresi gösterir.</p><input id="arU" class="noi18n" value="${esc(net.url)}" aria-label="ARES servis adresi" style="width:180px"> <input id="arK" class="noi18n" value="${esc(net.kod)}" placeholder="Eşleştirme kodu" aria-label="Eşleştirme kodu" style="width:120px"> <button class="pbtn" id="arD">Bağlantıyı dene</button><div id="arL" class="muted" style="margin:6px 0"></div>
    <select id="arO" class="noi18n" aria-label="Dil modeli" style="display:none"></select> <button class="pbtn pri" id="arRun">Türet</button></div></div>
    <div id="arJob">${aresJobHTML()}</div>
    <p style="text-align:right;margin:10px 0 0"><button class="pbtn" data-mclose="1">Kapat</button></p>`;
  $('#modal').style.display = 'flex'; const T = $('#arT'); T.value = inp.text; const cnt = () => { const n = inp.text.split('\n').filter(x => x.trim()).length; $('#arN').textContent = inp.text.trim() ? n + ' satır · ' + inp.text.length + ' karakter' : ''; };
  let tm = null; const keep = () => { markDirty(); clearTimeout(tm); tm = setTimeout(persistSoon, 500); }; cnt(); aresPaint();
  T.oninput = () => { inp.text = T.value; cnt(); keep(); };
  const add = t => { inp.text = (inp.text.trim() ? inp.text.replace(/\s+$/, '') + '\n' : '') + t; T.value = inp.text; cnt(); keep(); };
  box.onchange = ev => { const t = ev.target; if(t.id === 'arM') inp.useModel = t.checked; if(t.id === 'arS') inp.options.subsystems = t.checked; if(t.id === 'arI') inp.options.improvements = t.checked; if(t.id === 'arO'){ inp.options.model = t.value; aresNet.set({model:t.value}); }
    if(t.id === 'arU'){ if(!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(t.value.trim())){ t.value = aresNet.get().url; toast('Yalnız bu bilgisayardaki bir adres kullanılabilir (http://127.0.0.1:kapı)'); } else aresNet.set({url:t.value.trim()}); }
    if(t.id === 'arK') aresNet.set({kod:t.value.trim()}); keep(); };
  const test = async quiet => { const L = $('#arL'); if(!L) return; L.textContent = 'Bağlanılıyor…';
    try { const d = await aresCall('/durum', {timeout:6000}); if(!$('#arL')) return; $('#arL').innerHTML = `<span class="tsok">Bağlandı</span>${d.models.length ? '' : ' — Ollama\'da model bulunamadı'}`; const o = $('#arO'), want = inp.options.model || net.model || d.defaultModel; if(d.models.length){ o.innerHTML = d.models.map(m => `<option${m === want ? ' selected' : ''}>${esc(m)}</option>`).join(''); o.style.display = ''; inp.options.model = o.value; } }
    catch(e){ if($('#arL')) $('#arL').innerHTML = quiet ? '' : `<span class="tsbad">${esc(e.message)}</span>`; } };
  if(net.kod) test(true);
  box.onclick = async ev => { const id = (ev.target.closest('button') || {}).id;
    if(id === 'arC') add(cust.map(x => '- ' + x.replace(/\s*\n\s*/g, ' ')).join('\n'));
    if(id === 'arF'){ try { const f = await pickAny('.docx,.txt,.md', 'Word / metin (*.docx;*.txt;*.md)|*.docx;*.txt;*.md'); if(f) add(/\.docx$/i.test(f.name) ? (await docxBlocks(f.u8)).map(b => b.t === 'p' ? '- ' + b.x.trim() : b.t === 'h' ? (b.num ? b.num + ' ' : '') + (b.title || '') : b.t === 'row' ? '- ' + b.cells.map(c => c.replace(/\s+/g, ' ')).filter(Boolean).join(' | ') : '').filter(x => x.trim()).join('\n') : decodeText(f.u8).trim()); } catch(e){ toast('Dosya okunamadı: ' + e.message); } }
    if(id === 'arP') aresSavePacket(); if(id === 'arG'){ $('#modal').style.display = 'none'; aresImport(); }
    if(id === 'arD') test(false); if(id === 'arRun') aresRun(); if(id === 'arX') aresCancel(); };
}
/* ---------- kabul: ARES alanları gereksinime işlenir, SRS–SSRS bağı kurulur ---------- */
function aresAttr(key, label){ const c = reqCfg(); if(!c.attrs.some(a => a.key === key)) c.attrs.push({key, label}); return key; }
DERIVE_HOOKS.apply.push((list, opt, res) => {
  const L = list.filter(s => s.rule === 'ares' && s.req); if(!L.length) return;
  L.forEach(s => { const r = s.req; r.attrs = r.attrs || {};
    if(s.criteria){ aresAttr('olcut', 'Doğrulama ölçütü'); if(!r.attrs.olcut || s.state === 'güncelle') r.attrs.olcut = s.criteria; }
    if(s.tbd){ aresAttr('tbd', 'TBD / varsayım'); r.attrs.tbd = s.tbd.join('\n'); }
    if(s.sourceText && !String(r.srcText || '').trim()) r.srcText = s.sourceText;
    if(s.implicit) r.derivedFrom.implicit = 1; if(s.aresId) r.derivedFrom.aresId = s.aresId; if(s.parentLocal) r.derivedFrom.parentSig = 'ares:' + s.parentLocal; });
  /* üst ve alt hangi sırayla kabul edilirse edilsin bağ kurulur; önceden el ile bağlanmışsa dokunulmaz */
  const bySig = new Map(derivedReqs().map(r => [r.derivedFrom.sig, r])), der = new Set(Object.values(M.els).filter(x => x.kind === 'DeriveReqt').map(x => x.src));
  derivedReqs().forEach(r => { const p = r.derivedFrom.parentSig && bySig.get(r.derivedFrom.parentSig); if(p && !der.has(r.id) && reqStatus(p) !== 'İptal') addRel('DeriveReqt', r.id, p.id); });
});
VALIDATORS.push((add, els) => els.forEach(r => { if(r.kind !== 'Requirement' || !r.attrs || !String(r.attrs.tbd || '').trim() || reqStatus(r) === 'İptal') return; const on = reqStatus(r) === 'Onaylı'; add(on ? 'hata' : 'uyarı', on ? 'Onaylı gereksinimde açık TBD' : 'Açık TBD / varsayım', r, String(r.attrs.tbd).replace(/\n/g, '; ')); }));
/* ---------- geri bildirim: mühendis kararı ARES'e geri döner (insan döngüde değerlendirme ve izlenebilirlik veri seti) ---------- */
function aresFeedback(){
  const B = M.aresInbox; if(!B || !(B.items || []).length) return null; const bySig = new Map(derivedReqs().map(r => [r.derivedFrom.sig, r])), idx = relIdx(), skip = M.deriveSkip || {}, rid = r => ({id:r.reqId || '', level:reqLevel(r), text:r.text || ''});
  const items = B.items.map(s => { const r = bySig.get('ares:' + s.id), o = {id:s.id, aresId:s.aresId || '', level:s.level, subsystem:s.subsys || '', category:s.category || '', implicit:!!s.implicit, sourceText:s.sourceText || '', generated:s.text, tbd:s.tbd || []};
    if(!r) return Object.assign(o, {decision:skip['ares:' + s.id] ? 'ret' : 'bekliyor'});
    const same = String(r.text || '').trim() === String(r.derivedFrom.gen || '').trim();
    return Object.assign(o, {decision:reqStatus(r) === 'İptal' ? 'iptal' : same ? 'kabul' : 'düzenlendi', final:r.text || '', reqId:r.reqId || '', status:reqStatus(r), issues:reqQuality(r).filter(x => x[0] !== 'bilgi').map(x => x[1]), openTbd:String((r.attrs || {}).tbd || '').split('\n').filter(Boolean),
      trace:{parents:(idx.DeriveReqt || []).filter(x => x.src === r.id && E(x.tgt)).map(x => rid(E(x.tgt))), children:(idx.DeriveReqt || []).filter(x => x.tgt === r.id && E(x.src)).map(x => rid(E(x.src))), satisfiedBy:(idx.Satisfy || []).filter(x => x.tgt === r.id && E(x.src)).map(x => E(x.src).name || ''), verifiedBy:(idx.Verify || []).filter(x => x.tgt === r.id && E(x.src)).map(x => ({name:E(x.src).name || '', result:testResult(E(x.src))}))}}); });
  const n = k => items.filter(x => x.decision === k).length, done = items.length - n('bekliyor');
  return {schema:'ares/feedback', version:1, generated:new Date().toISOString(), tool:'SysML Modelleyici ' + APP_VER, model:{name:E(M.rootId).name, uid:M.uid || '', classification:secLabel()}, runs:B.runs || [],
    summary:{total:items.length, accepted:n('kabul'), edited:n('düzenlendi'), rejected:n('ret'), cancelled:n('iptal'), pending:n('bekliyor'), acceptRate:done ? +((n('kabul') + n('düzenlendi')) / done).toFixed(3) : null, untouchedRate:done ? +(n('kabul') / done).toFixed(3) : null}, items};
}
function aresFeedbackExport(){ const f = aresFeedback(); if(!f) return toast('Geri bildirim için önce ARES önerileri alınmalı'); download(new Blob([JSON.stringify(f, null, 1)], {type:'application/json'}), fileSafe(E(M.rootId).name) + ' - ARES geri bildirimi.json'); toast(`${f.items.length} öneri: ${f.summary.accepted} kabul, ${f.summary.edited} düzenlendi, ${f.summary.rejected} ret, ${f.summary.pending} bekliyor`); }
{ const css = document.createElement('style'); css.textContent = `.arop{display:flex;flex-wrap:wrap;gap:4px 18px;margin:8px 0}.arway{display:grid;grid-template-columns:1fr 1.35fr;gap:18px;border-top:1px solid #d5dbe3;padding-top:10px}.arway p{margin:3px 0 7px}@media (max-width:700px){.arway{grid-template-columns:1fr}}.arway input,.arway select{font:inherit;padding:4px 6px;border:1px solid #c8cfd9;border-radius:4px;background:#fff}.arjob{margin-top:10px;padding:8px 10px;border:1px solid #c8d0db;border-radius:4px;background:#f7f9fc}.arjob .cbar{margin:6px 0}.arjob .cbar i{background:#2d7ff9}.arjob pre{margin:6px 0 0;font-size:11px;white-space:pre-wrap;color:#5a6677}`; document.head.appendChild(css); }
if(typeof MENU_GROUPS !== 'undefined'){ MENU_GROUPS.req.cls.unshift(['Gereksinimler', /^ARES ile gereksinim/]); }
if(typeof UI_RULES !== 'undefined') UI_RULES.unshift([/^ARES ile/i, 'wand']);
