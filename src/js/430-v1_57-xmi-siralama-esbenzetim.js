/* ================= v1.57: XMI'DA SIRALAMA DİYAGRAMI (uml:Interaction) VE PARAMETRİK EŞBENZETİM ================= */
/* ---------- XMI dışa aktarma ---------- */
/* Mesaj sırası ve fragment kapsamı modelde değil diyagramdadır (y konumu); etkileşimin ilk sıralama diyagramından okunur. */
function seqTree(inter){
  const d = Object.values(M.els).find(x => x.kind === 'Diagram' && x.dtype === 'sd' && x.owner === inter.id), own = Object.values(M.els).filter(r => isMsg(r.kind) && r.owner === inter.id);
  if(!d) return {items:own.map(m => ({m})), fr:new Map()};
  const seen = new Set(), msgs = d.edges.filter(e => e.el && E(e.el) && isMsg(E(e.el).kind)).sort((a, b) => (a.y || 0) - (b.y || 0)).filter(e => !seen.has(e.el) && seen.add(e.el)).map(e => ({m:E(e.el), y:e.y || 0}));
  const ll = d.shapes.filter(s => E(s.el) && E(s.el).kind === 'Lifeline'), fr = d.shapes.filter(s => E(s.el) && E(s.el).kind === 'Fragment').map(s => { const e = E(s.el), ops = (e.op || 'alt') === 'ref' ? [''] : fragOps(e); return {f:e, y:s.y, h:s.h, x:s.x, w:s.w, seps:fragSeps(s, ops.length), ops:ops.map(g => ({g, items:[]})), cov:ll.filter(l => l.x + l.w / 2 >= s.x && l.x + l.w / 2 <= s.x + s.w).map(l => l.el)}; });
  const inside = (y, f) => y >= f.y && y <= f.y + f.h, area = f => f.w * f.h, root = [];
  const slot = (y, self) => { const c = fr.filter(f => f !== self && inside(y, f) && (!self || (area(f) > area(self) && self.y + self.h <= f.y + f.h + 1 && self.x >= f.x - 1 && self.x + self.w <= f.x + f.w + 1))).sort((a, b) => area(a) - area(b))[0]; if(!c) return root; let i = 0; c.seps.forEach((v, k) => { if(y > c.y + v) i = k + 1; }); return c.ops[Math.min(i, c.ops.length - 1)].items; };
  msgs.concat(fr.map(f => ({fr:f, y:f.y}))).sort((a, b) => a.y - b.y).forEach(o => slot(o.y, o.fr).push(o));
  own.filter(m => !seen.has(m.id)).forEach(m => root.push({m}));
  return {items:root};
}
function xmiInteraction(e, tag, c){
  const {xid, X} = c, ll = kidsOf(e.id).filter(k => k.kind === 'Lifeline'), T = seqTree(e), msgs = []; let h = `<${tag} xmi:type="uml:Interaction" xmi:id="${xid(e.id)}" name="${X(e.name || '')}" visibility="public">${c.docC(e)}`;
  const occ = (m, end, l) => `<fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="${xid(m.id)}_${end}" covered="${xid(l)}" message="${xid(m.id)}"/>`;
  const emit = L => L.map(o => { if(o.m){ msgs.push(o.m); return (o.m.fl === 'found' ? '' : occ(o.m, 's', o.m.src)) + (o.m.fl === 'lost' ? '' : occ(o.m, 'r', o.m.tgt)); }
    const f = o.fr, id = xid(f.f.id), cov = f.cov.length ? ` covered="${f.cov.map(xid).join(' ')}"` : '';
    if(f.f.op === 'ref') return `<fragment xmi:type="uml:InteractionUse" xmi:id="${id}" name="${X(f.f.name || '')}"${cov}/>` + f.ops.map(p => emit(p.items)).join('');
    return `<fragment xmi:type="uml:CombinedFragment" xmi:id="${id}" name="${X(f.f.name || '')}" interactionOperator="${X(f.f.op || 'alt')}"${cov}>${f.ops.map((p, i) => `<operand xmi:type="uml:InteractionOperand" xmi:id="${id}_o${i}">${p.g ? `<guard xmi:type="uml:InteractionConstraint" xmi:id="${id}_g${i}"><specification xmi:type="uml:LiteralString" xmi:id="${id}_gs${i}" value="${X(p.g)}"/></guard>` : ''}${emit(p.items)}</operand>`).join('')}</fragment>`; }).join('');
  h += ll.map(l => l.type && E(l.type) ? `<ownedAttribute xmi:type="uml:Property" xmi:id="${xid(l.id)}_rep" name="${X(l.name || '')}" type="${xid(l.type)}"/>` : '').join('');
  h += ll.map(l => `<lifeline xmi:type="uml:Lifeline" xmi:id="${xid(l.id)}" name="${X(l.name || '')}"${l.type && E(l.type) ? ` represents="${xid(l.id)}_rep"` : ''}/>`).join('') + emit(T.items);
  const SORT = {MsgSync:'synchCall', MsgAsync:'asynchSignal', MsgReply:'reply'};
  h += msgs.map(m => `<message xmi:type="uml:Message" xmi:id="${xid(m.id)}" name="${X(m.name || '')}" messageSort="${SORT[m.kind]}"${m.fl === 'found' ? '' : ` sendEvent="${xid(m.id)}_s"`}${m.fl === 'lost' ? '' : ` receiveEvent="${xid(m.id)}_r"`}/>`).join('');
  return h + `</${tag}>`;
}
/* ---------- XMI içe aktarma ---------- */
function xmiImportInteraction(xn, owner, C){
  const own = canOwn(E(owner).kind, 'Interaction') ? owner : nearestPkg(owner), it = C.add('Interaction', own, xn), ch = (n, l) => [...n.children].filter(c => c.localName === l);
  ch(xn, 'lifeline').forEach(l => { const e = C.add('Lifeline', it.id, l), rp = C.byId.get(C.ref1(l, 'represents')); C.post.push(() => { if(!rp) return; const mp = C.R(C.idOf(rp)), t = mp && E(mp) && E(mp).type || C.R(C.typeOf(rp).id); if(t && E(t) && ['Block', 'InterfaceBlock', 'Actor'].includes(E(t).kind)) e.type = t; if(!e.name && C.nameOf(rp)) e.name = C.nameOf(rp); }); });
  const evL = new Map(), items = [], walk = (n, out) => ch(n, 'fragment').forEach(f => { const t = C.xtype(f);
    if(/OccurrenceSpecification$/.test(t)){ evL.set(C.idOf(f), C.ref1(f, 'covered')); const m = C.ref1(f, 'message'); if(m) out.push({m}); }
    else if(t === 'CombinedFragment' || t === 'InteractionUse'){
      const ops = ch(f, 'operand'), gs = ops.map(o => { const g = ch(o, 'guard')[0], sp = g && ch(g, 'specification')[0]; return sp ? sp.getAttribute('value') || (ch(sp, 'body')[0] || {}).textContent || '' : ''; }), rf = t === 'InteractionUse' ? C.byId.get(C.ref1(f, 'refersTo')) : null;
      const e = C.add('Fragment', it.id, f, {op:t === 'InteractionUse' ? 'ref' : f.getAttribute('interactionOperator') || 'alt', guards:gs.join('\n')}); if(rf && !e.name) e.name = C.nameOf(rf);
      const o = {f:e.id, cov:C.refs(f, 'covered'), ops:ops.map(() => [])}; out.push(o); ops.forEach((p, i) => walk(p, o.ops[i]));
    } else if(!/^(ExecutionOccurrence|BehaviorExecution|ActionExecution|StateInvariant)/.test(t)) C.skip(t); });
  walk(xn, items);
  const K = {synchCall:'MsgSync', asynchCall:'MsgAsync', asynchSignal:'MsgAsync', reply:'MsgReply', createMessage:'MsgAsync', deleteMessage:'MsgAsync'};
  C.post.push(() => ch(xn, 'message').forEach(m => { const s = C.R(evL.get(C.ref1(m, 'sendEvent'))), t = C.R(evL.get(C.ref1(m, 'receiveEvent'))); if(!s && !t){ C.skip('Message'); return; }
    const r = C.relAdd(K[m.getAttribute('messageSort') || 'synchCall'] || 'MsgAsync', s || t, t || s, it.id, {name:C.nameOf(m)}); if(!s) r.fl = 'found'; if(!t) r.fl = 'lost'; C.map.set(C.idOf(m), r.id); }));
  C.seq.set(it.id, {items, R:C.R}); return it;
}
/* yerleşim bilgisi taşımayan (ör. Cameo) dosyalar için: mesaj sırası ve fragment ağacından sıralama diyagramı */
function xmiSeqDiagrams(seq){
  let n = 0;
  seq.forEach((S, id) => { if(!E(id) || Object.values(M.els).some(d => d.kind === 'Diagram' && d.owner === id && d.dtype === 'sd')) return;
    const ll = kidsOf(id).filter(k => k.kind === 'Lifeline'); if(!ll.length) return;
    const d = mk('Diagram', id, {name:E(id).name || 'Sıralama', dtype:'sd', shapes:[], edges:[], vx:60, vy:70, z:1}), sh = new Map(); ll.forEach((l, i) => sh.set(l.id, addShape(d, l.id, i * 200, 0))); let y = 70; const done = new Set();
    const run = (L, dep) => L.forEach(o => {
      if(o.m){ const r = E(S.R(o.m)); if(!r || done.has(r.id) || !sh.has(r.src) || !sh.has(r.tgt)) return; done.add(r.id); y += 40; d.edges.push({id:uid(), s:sh.get(r.src).id, t:sh.get(r.tgt).id, el:r.id, y}); if(r.src === r.tgt && !r.fl) y += 20; return; }
      const cv = o.cov.map(S.R).filter(x => sh.has(x)).map(x => sh.get(x)), A = cv.length ? cv : [...sh.values()], x0 = Math.min(...A.map(s => s.x)) - 20 + dep * 8, x1 = Math.max(...A.map(s => s.x + s.w)) + 20 - dep * 8, y0 = y + 24, seps = []; y = y0 + 16;
      o.ops.forEach((p, i) => { if(i){ y += 24; seps.push(y - y0); } run(p, dep + 1); }); y += 28; const f = addShape(d, o.f, x0, y0, x1 - x0, y - y0); f.seps = seps; });
    run(S.items, 0); d.shapes.forEach(s => { if(E(s.el).kind === 'Lifeline') s.h = Math.max(s.h, y + 60); }); n++; });
  return n;
}
/* ---------- parametrik eşbenzetim ----------
   İsteğe bağlı (diyagram başına, varsayılan kapalı). Her örneklemede bağlam bloğunun ve part tiplerinin kısıt blokları çözülür:
   girdiler — varsayılan değeri olan değişkenler (durum eylemleri ve der() bunları değiştirir); çıktılar — varsayılanı olmayan, çözücünün
   bulduğu değerler. Rol model kurulurken belli olduğundan iki taraf aynı değişkeni yazmaz. Yalnız girdi değiştiyse yeniden çözülür. */
/* çözüm birimleri: önce part tiplerinin kendi kısıtları (değişken adı "part.değer"), sonra bağlam bloğu; part çıktısı bağlam için girdidir */
const hasCP = id => kidsOf(id).some(c => c.kind === 'ConstraintProp' && c.type && E(c.type));
function simParUnits(){ if(!SIM || !SIM.vars || !E(SIM.ctx)) return []; const U = kidsOf(SIM.ctx).filter(p => p.kind === 'Part' && p.type && E(p.type) && p.type !== SIM.ctx && hasCP(p.type)).map(p => ({block:p.type, pre:p.name + '.'})); if(hasCP(SIM.ctx)) U.push({block:SIM.ctx, pre:''}); return U; }
function simParPlan(){
  if(SIM.parP && SIM.parP.ctx === SIM.ctx && SIM.parP.rev === REV) return SIM.parP;
  const P = {ctx:SIM.ctx, rev:REV, units:[], out:[], last:new Map()}, done = new Set();
  simParUnits().forEach(u => { const r = parSolve(u.block), U = Object.assign({inp:[], out:[], key:null}, u);
    r.vals.forEach(x => { const c = x.ctx ? E(x.ctx) : null; if(x.ctx ? u.pre || !(c && c.owner === u.block) : x.v.owner !== u.block) return; const o = {k:'V:' + (x.ctx || '') + ':' + x.v.id, n:u.pre + (c ? c.name + '.' : '') + x.v.name}; if(numOf(x.v.def) != null || done.has(o.n)) U.inp.push(o); else { U.out.push(o); done.add(o.n); } });
    if(U.out.length || r.checks.length) P.units.push(U); P.out.push(...U.out); });
  return SIM.parP = P;
}
function simParSync(){
  if(!SIM || !SIM.par) return; const P = simParPlan(), V = SIM.vars; if(!P.out.length) return;
  P.out.forEach(o => { if(P.last.has(o.n) && V.get(o.n) !== P.last.get(o.n) && !P.warn){ P.warn = 1; simLog(`⚠ ${o.n} parametrik çözücünün çıktısı; eylemin atadığı değer her adımda yeniden hesaplanır`); } });
  P.units.forEach(U => {
    const over = new Map(); U.inp.forEach(o => { const v = numOf(V.get(o.n)); if(v != null) over.set(o.k, v); });
    const key = [...over.values()].join('|'); if(key === U.key){ U.out.forEach(o => P.last.has(o.n) && V.set(o.n, P.last.get(o.n))); return; }
    U.key = key; P.n = (P.n || 0) + 1; let r; try { r = parSolve(U.block, over); } catch(e){ appErr('simPar', e); return; }
    const val = new Map(r.vals.map(x => ['V:' + (x.ctx || '') + ':' + x.v.id, x.val]));
    U.out.forEach(o => { const v = val.get(o.k); if(v != null && isFinite(v)){ const w = +v.toPrecision(12); V.set(o.n, w); P.last.set(o.n, w); } });
    const bad = r.eqs.filter(q => q.status === 'çelişki' || q.status === 'çözülemedi').map(q => q.src).join('; '); if(bad && U.bad !== bad) simLog('⚠ Parametrik: sağlanmayan / çözülemeyen denklem — ' + bad.slice(0, 160)); U.bad = bad;
  });
}
{
  const _ss = simSample; simSample = function(){ simParSync(); return _ss.apply(this, arguments); };
  const _st = simStart; simStart = function(){ _st.apply(this, arguments); if(!SIM) return; const d = E(SIM.d); SIM.par = !!(d && d.simPar); if(SIM.par){ simParSync(); if(SIM.series && SIM.series.length) SIM.series.pop(); simSample(); renderSimBar(); } };
  SIMBAR_HOOKS.push(bar => { if(!bar || !SIM || bar.style.display === 'none' || !simParUnits().length) return; const hd = bar.querySelector('.simv .simvh'); if(!hd) return; const P = simParPlan();
    hd.insertAdjacentHTML('beforeend', `<label class="vchk simpar" title="Her adımda bağlam bloğunun ve part'larının kısıt blokları (parametrik diyagram) o anki değerlerle çözülür. Çıktılar: ${esc(P.out.map(o => o.n).join(', ') || 'yok — varsayılanı boş bir değer bağlayın')}"><input type="checkbox" data-simpar="1"${SIM.par ? ' checked' : ''}> Parametrik bağ${SIM.par ? ` <span class="muted">(${P.out.length} çıktı)</span>` : ''}</label>`);
    if(!bar._v5){ bar._v5 = 1; bar.addEventListener('change', ev => { if(ev.target.dataset.simpar == null || !SIM) return; SIM.par = ev.target.checked; const d = E(SIM.d); if(d){ if(SIM.par) d.simPar = 1; else delete d.simPar; markDirty(); persistSoon(); } if(SIM.par) SIM.parP = null; simSample(); renderSimBar(); renderDiagram(); }, true); } });
  const css = document.createElement('style'); css.textContent = '.simpar{margin-left:8px;white-space:nowrap}'; document.head.appendChild(css);
}
