/* ================= v1.54: GİRDİ GÜVENLİĞİ =================
   Model dosyaları başkasından gelebilir (paylaşılan .sysml, modül, yedek). Metin alanları ekrana yazılırken esc() ile kaçışlanır;
   burada ayrıca HTML / SVG özniteliğine doğrudan giren yapısal alanlar (kimlik, renk, yön, tür, sayı) yüklenirken doğrulanır.
   Üçüncü katman: derlemede eklenen CSP yalnız uygulamanın kendi betiğine (sha256) izin verir (tools/build.py). */
const SAFE_ID = /^[A-Za-z0-9_.:@-]{1,120}$/, SAFE_COL = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\))$/;
const COL_KEYS = new Set(['fill', 'stroke', 'color', 'col', 'iconColor', 'bg', 'line', 'lineCol', 'txtCol']);
const ENUM_KEYS = {dir:/^(in|out|inout)?$/, ptype:/^(psd|sine|srs|thermal|acoustic)?$/, dtype:/^[a-z]{2,8}$/, iconMode:/^[a-zA-Z]{0,16}$/, kind:/^[A-Za-z]{1,40}$/};
const NUM_KEYS = new Set(['x', 'y', 'w', 'h', 'z', 'vx', 'vy', 'fs', 'lx', 'ly', 'dx', 'dy']);
function sanitizeModel(m){
  if(!m || typeof m !== 'object' || !m.els || typeof m.els !== 'object') return 0;
  let n = 0;
  /* 1) güvensiz kimlikler: yeni kimlik verilir, tam eşleşen tüm başvurular güncellenir */
  const map = new Map(), bad = id => typeof id === 'string' && !SAFE_ID.test(id);
  const badId = id => { if(!map.has(id)) map.set(id, '_g' + (map.size + 1).toString(36) + Math.random().toString(36).slice(2, 10)); };
  Object.keys(m.els).forEach(k => { if(bad(k)) badId(k); const e = m.els[k]; if(e && e.kind === 'Diagram') [e.shapes, e.edges].forEach(L => Array.isArray(L) && L.forEach(s => { if(s && bad(s.id)) badId(s.id); })); });
  const walk = (o, dep, inDia) => {
    if(!o || typeof o !== 'object' || dep > 40) return;
    for(const k of Object.keys(o)){
      if(k === '__proto__' || k === 'constructor' || k === 'prototype'){ delete o[k]; n++; continue; }
      const v = o[k];
      if(typeof v === 'string'){
        if(map.size && map.has(v)){ o[k] = map.get(v); n++; continue; }
        if(COL_KEYS.has(k) && v && !SAFE_COL.test(v) && /["'<>&;]/.test(v)){ delete o[k]; n++; continue; }
        if(inDia && NUM_KEYS.has(k)){ const f = parseFloat(v); if(isFinite(f)) o[k] = f; else delete o[k]; n++; }
      } else if(v && typeof v === 'object') walk(v, dep + 1, inDia);
    }
  };
  for(const k of Object.keys(m.els)){
    const e = m.els[k]; if(!e || typeof e !== 'object') continue;
    for(const f in ENUM_KEYS) if(e[f] != null && !(typeof e[f] === 'string' && ENUM_KEYS[f].test(e[f]))){ if(f === 'ptype') e[f] = 'psd'; else if(f === 'kind') e[f] = 'Gecersiz'; else if(f === 'dtype') e[f] = 'bdd'; else delete e[f]; n++; }
    walk(e, 0, e.kind === 'Diagram');
  }
  for(const k of Object.keys(m)) if(k !== 'els'){ const w = {v:m[k]}; walk(w, 0, false); m[k] = w.v; }
  if(map.size){ const els = {}; for(const k in m.els) els[map.get(k) || k] = m.els[k]; m.els = els; }
  return n;
}
