/* ================= v1.55: KARANLIK TEMA (gerçek palet) =================
   Eski yöntem panelleri filter:invert ile ters çeviriyordu: simgeler kayboluyor, durum renkleri bozuluyordu.
   Yeni yöntem: açık temanın stil kuralları okunur, her renk rolüne göre (zemin / yazı / kenarlık) OKLCH uzayında
   koyu karşılığına çevrilir ve body.dark altında üretilir — ayrı bir renk listesi tutulmaz, yeni eklenen stil
   kendiliğinden kapsanır. Çalışma anında üretilen satır içi renkler ve panel SVG'leri gözlemciyle aynı işlevden geçer.
   Diyagram tuvali beyaz kalır: ekranda görülen, dışa aktarılan resimle aynıdır. */
const DK = (() => {
  const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }, gam = c => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(c * 255))); };
  const NAMED = {white:'#ffffff', black:'#000000', red:'#ff0000', gray:'#808080', grey:'#808080'};
  const parse = s => { s = s.trim().toLowerCase(); s = NAMED[s] || s; let m;
    if((m = s.match(/^#([0-9a-f]{3,8})$/))){ let h = m[1]; if(h.length === 3 || h.length === 4) h = [...h].map(c => c + c).join(''); if(h.length !== 6 && h.length !== 8) return null; return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1]; }
    if((m = s.match(/^rgba?\(([^)]+)\)$/))){ const a = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); return a.length >= 3 && a.every(isFinite) ? [a[0], a[1], a[2], a[3] == null ? 1 : a[3]] : null; }
    return null; };
  const toLch = ([r, g, b]) => { r = lin(r); g = lin(g); b = lin(b); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s; return [L, Math.hypot(A, B), Math.atan2(B, A)]; };
  const fromLch = (L, C, h) => { for(let i = 0; i < 12; i++){ const A = C * Math.cos(h), B = C * Math.sin(h), l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
      const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s; if(Math.min(r, g, b) > -0.002 && Math.max(r, g, b) < 1.002 || i === 11) return [gam(r), gam(g), gam(b)]; C *= 0.85; } };
  const cache = new Map();
  /* rol: bg (zemin), fg (yazı / çizgi), bd (kenarlık) */
  const one = (str, role) => { const k = role + str; if(cache.has(k)) return cache.get(k); let out = str; const c = parse(str);
    if(c && c[3] > 0){ let [L, C, h] = toLch(c); const L0 = L;
      if(role === 'bg'){ if(L > 0.5 && !(C > 0.115 && L < 0.82)){ if(C < 0.012) L = L > 0.93 ? 0.262 - (1 - L) * 1.15 : 0.2 + (0.93 - L) * 0.75; else L = Math.min(0.46, 0.27 + (1 - L) * 0.95); if(C < 0.012){ C = 0.018; h = 4.5; } else C = Math.min(C * 1.7, 0.085); } }
      else if(role === 'fg'){ if(L < 0.74){ L = 1.02 - 0.48 * L; C = Math.min(C, 0.14); } }
      else if(L > 0.6 && C < 0.09){ L = 0.3 + (1 - L) * 0.75; C = Math.max(0.018, Math.min(C, 0.06)); if(C < 0.02) h = 4.5; } else if(L < 0.45) L = 0.62;
      if(L !== L0){ const [r, g, b] = fromLch(L, C, h); out = c[3] < 1 ? `rgba(${r},${g},${b},${+c[3].toFixed(3)})` : '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join(''); } }
    cache.set(k, out); return out; };
  const RX = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/g;
  const val = (v, role) => /url\(/.test(v) ? v : v.replace(RX, c => one(c, role));
  const roleOf = p => /^(background|background-color|background-image)$/.test(p) ? 'bg' : /^(border|outline|column-rule)/.test(p) ? 'bd' : /^(color|fill|stroke|caret-color|text-decoration)/.test(p) ? 'fg' : p.startsWith('--') ? (/bg|panel/.test(p) ? 'bg' : /line/.test(p) ? 'bd' : 'fg') : null;
  const lum = s => { const c = parse(s); return c ? toLch(c) : null; };
  return {one, val, roleOf, lum, parse};
})();
const DK_SKIP_SEL = /^(#toolbar|#svg|#canvasWrap$|\.cover|\.dz)/;
let DK_SRC = '';
function darkCSS(){
  const out = [];
  const rules = (list, wrap) => { for(const r of list){
    if(r.cssRules && r.media){ if(/print/.test(r.media.mediaText)) continue; const n = out.length; rules(r.cssRules); const inner = out.splice(n); if(inner.length) out.push(`@media ${r.media.mediaText}{${inner.join('')}}`); continue; }
    if(!r.selectorText || !r.style) continue;
    const body = r.cssText.slice(r.cssText.indexOf('{') + 1, r.cssText.lastIndexOf('}')), dec = [];
    body.split(/;(?![^(]*\))/).forEach(d => { const i = d.indexOf(':'); if(i < 0) return; const p = d.slice(0, i).trim(), v = d.slice(i + 1).trim(), role = DK.roleOf(p); if(!role) return; dec.push(p + ':' + DK.val(v, role)); }); /* değişmeyenler de yazılır: özgüllük sırası korunur (ör. .vb.pri) */
    if(!dec.length) continue;
    const sel = r.selectorText.split(/,(?![^(]*\))/).map(s => s.trim()).filter(s => !DK_SKIP_SEL.test(s)).map(s => s === ':root' ? 'body.dark' : /^html\b/.test(s) ? null : /^body\b/.test(s) ? s.replace(/^body/, 'body.dark') : 'body.dark ' + s).filter(Boolean);
    if(sel.length) out.push(sel.join(',') + '{' + dec.join(';') + '}');
  } };
  for(const sh of document.styleSheets){ if(sh.ownerNode && sh.ownerNode.id === 'dkCss') continue; try { rules(sh.cssRules); } catch(e){ appErr('dark', e); } }
  return out.join('\n') + `
body.dark{color-scheme:dark}body.dark #svg,body.dark #inl{color-scheme:light}
body.dark #canvasWrap{background:#fff}body.dark #view{color:var(--txt)}
body.dark :where(input:not([type=checkbox],[type=radio],[type=color],[type=range]),select,textarea){background-color:#1b222c;color:#dfe5ec;border-color:#46515f}
body.dark #toolbar{background:#161c25;border-bottom:1px solid #323c49}body.dark #toolbar button{background:#262f3b;border-color:#3d4957}body.dark #toolbar button:hover{background:#334050}
body.dark ::selection{background:#2f5f9e;color:#fff}`;
}
/* çalışma anında üretilen satır içi stiller ve panel SVG'leri: özgün değer saklanır, açık temaya dönünce geri yazılır */
const DK_ORIG = new Map();
const DK_PROPS = ['color', 'background-color', 'background', 'border-color', 'border-left-color', 'border-top-color', 'border-bottom-color', 'border-right-color', 'outline-color', 'fill', 'stroke'];
function darkSvgAttr(n, a, v){
  const L = DK.lum(v); if(!L) return v; if(n.tagName === 'text' || n.tagName === 'tspan') return DK.one(v, 'fg');
  if(a === 'stroke') return L[0] > 0.8 && L[1] < 0.05 ? DK.one(v, 'bd') : DK.one(v, 'fg');
  return L[0] > 0.8 ? DK.one(v, 'bg') : L[0] < 0.45 ? DK.one(v, 'fg') : v;
}
function darkNode(n){
  if(DK_ORIG.has(n) || !n.isConnected) return; const st = n.style, rec = [];
  if(st && st.length && n.hasAttribute('style')) DK_PROPS.forEach(p => { if(p === 'background' && st.getPropertyValue('background-color')) return; const v = st.getPropertyValue(p); if(!v) return; const w = DK.val(v, DK.roleOf(p)); if(w !== v){ rec.push(['s', p, v]); st.setProperty(p, w); } });
  if(n.ownerSVGElement !== undefined && !n.closest('.ic, .ti')) ['fill', 'stroke', 'color'].forEach(a => { const v = n.getAttribute(a); if(!v || v === 'none' || v === 'currentColor') return; const w = a === 'color' ? DK.one(v, 'fg') : darkSvgAttr(n, a, v); if(w !== v){ rec.push(['a', a, v]); n.setAttribute(a, w); } });
  if(rec.length) DK_ORIG.set(n, rec);
}
const DK_ROOTS = ['#left', '#palette', '#tabs', '#view', '#ctx', '#modalBox', '#status', '#toast', '#empty'];
function darkTree(root){ if(root.nodeType !== 1 || root.id === 'svg' || root.closest('#svg, #toolbar')) return; const q = '[style], svg [fill], svg [stroke], svg[fill], svg[stroke]'; if(root.matches(q) || root.ownerSVGElement) darkNode(root); root.querySelectorAll(q).forEach(n => { if(n.id !== 'svg') darkNode(n); }); }
let DK_OBS = null;
function darkSync(){
  const on = document.body.classList.contains('dark'); let el = document.getElementById('dkCss');
  if(!on){ if(el) el.disabled = true; if(DK_OBS){ DK_OBS.disconnect(); DK_OBS = null; } DK_ORIG.forEach((rec, n) => rec.forEach(([t, p, v]) => t === 's' ? n.style.setProperty(p, v) : n.setAttribute(p, v))); DK_ORIG.clear(); return; }
  if(!el){ el = document.createElement('style'); el.id = 'dkCss'; el.className = 'noi18n'; document.head.appendChild(el); }
  const src = darkCSS(); if(src !== DK_SRC || !el.textContent){ DK_SRC = src; el.textContent = src; } el.disabled = false; document.head.appendChild(el);
  DK_ROOTS.forEach(s => { const r = $(s); if(r) darkTree(r); });
  if(!DK_OBS){ let n = 0; DK_OBS = new MutationObserver(ms => { ms.forEach(m => m.addedNodes.forEach(darkTree)); if(++n % 40 === 0) DK_ORIG.forEach((_, k) => { if(!k.isConnected) DK_ORIG.delete(k); }); }); DK_ROOTS.concat('#tourOv').forEach(s => { const r = $(s); if(r) DK_OBS.observe(r, {childList:true, subtree:true}); }); }
}
BOOT_HOOKS.push(() => { if(document.body.classList.contains('dark')) darkSync(); });
