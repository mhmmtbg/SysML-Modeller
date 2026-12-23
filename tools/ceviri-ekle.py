#!/usr/bin/env python3
"""İngilizce arayüz sözlüğüne satır ekler:  python3 tools/ceviri-ekle.py dosya.tsv
Satır biçimi: TÜRKÇE<TAB>İNGİLİZCE ("#" ile başlayan satır yorum). {0}, {1}… içeren satırlar kalıp olarak eklenir (en uzun önce denenir).
Çevrilmemiş arayüz metinlerini bulmak için: node tools/en-tarama.js"""
import json, os, re, sys
P = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src/i18n/dict.json')
d = json.load(open(P, encoding='utf-8')); tpl = dict(map(tuple, d['tpl'])); n = 0
for i, l in enumerate(open(sys.argv[1], encoding='utf-8').read().split('\n'), 1):
    if not l.strip() or l.startswith('#'): continue
    a = l.split('\t')
    if len(a) != 2: sys.exit(f'{i}. satır: tam bir sekme bekleniyor')
    k, v = a[0].strip(), a[1].strip(); hs = lambda s: sorted(set(re.findall(r'\{\d+\}', s)))
    if hs(k) != hs(v): sys.exit(f'{i}. satır: yer tutucular eşleşmiyor')
    (tpl if hs(k) else d['exact'])[k] = v; n += 1
d['tpl'] = sorted(([k, v] for k, v in tpl.items()), key=lambda x: -len(re.sub(r'\{\d+\}', '', x[0])))
json.dump(d, open(P, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(n, 'satır işlendi; tam', len(d['exact']), 'kalıp', len(d['tpl']))
