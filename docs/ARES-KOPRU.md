# ARES köprüsü — veri alışverişi şeması (sürüm 2)

SysML Modelleyici ile ARES ayrı uygulamalardır; aralarında yalnız JSON gider. Karşı taraf ARES deposundaki `integrations/sysml` klasörüdür; ARES'in motoru ve prompt'u değişmez.

| Yol | Ne zaman | Nasıl |
|---|---|---|
| Doğrudan | ARES aynı bilgisayarda | `python -m integrations.sysml --servis` → Gereksinimler ▾ → ARES ile gereksinim türet… → Türet |
| Dosya | Kapalı ağdaki bilgisayar | Paketi kaydet → `python -m integrations.sysml "paket.json"` → Öneri dosyasını al… |
| Var olan ARES çıktısı | `data/output/*.json` | Gereksinimler ▾ → ARES önerilerini içe aktar (dönüştürme gerekmez) |

İçe aktarılan öneriler modelde birikir (`aresInbox`); aynı `id` ikinci kez eklenmez. Kabul, ret ve izlenebilirlik kurallı türetmeyle aynı akıştan geçer.

## Bağlam paketi (`schema: "sysml-modeler/ares-context"`, sürüm 2)

| Alan | İçerik |
|---|---|
| `model` | model adı, `uid`, gizlilik derecesi |
| `stakeholder` | `text` — ARES'e giden ham paydaş metni; `useModel` — modelden bağlam metni üretilsin mi |
| `options` | `model` (Ollama modeli), `subsystems`, `improvements` |
| `conventions` | dil (`tr`), zorunluluk eki (`-ecektir / -acaktır`), kimlik önekleri, doğrulama yöntemleri, seviyeler, kategoriler |
| `instructions` | dil modeline yönerge (tek zorunluluk fiili, birimli sayılar, yer tutucu yok, `sources` doldurulmalı) |
| `outputSchema` | beklenen çıktının örnek yapısı |
| `requirements[]` | `id, reqId, level, subsystem, title, text, verification, status, categories[], parents[], satisfiedBy[]` |
| `blocks[]` | `id, name, level, doc, parts[] (name, typeName, multiplicity), values[] (name, value, unit), ports[]` |
| `interfaces[]` | `id, icdId, name, from, to, direction (1 / -1 / 0), items[] (name, type, unit), characteristics, protocol, type` |
| `functions[]` | `id, name, kind, owner, allocatedTo[]` |
| `stateMachines[]` | `id, name, context, states[], transitions[] (from, to, trigger, guard)` |
| `environment[]` | test profilleri: `id, name, type (psd/sine/srs/thermal), level, standard, summary` |
| `failureModes[]` | `id, name, item, effect, S, rpn, action` |
| `gaps[]` | kapsama haritasındaki boş hücreler: `block, blockName, category, categoryName` |

## ARES çıktısı (`schema: "ares/suggestions"`, sürüm 2; sürüm 1 de kabul edilir)

```json
{
  "schema": "ares/suggestions",
  "version": 2,
  "engine": "ARES",
  "run": {"model": "gemma4:12b", "commit": "…", "seconds": 412},
  "suggestions": [
    {
      "id": "ares-0001",
      "level": "Alt Sistem",
      "subsystem": "Güç Birimi",
      "title": "Aşırı akım koruması",
      "text": "Güç Birimi çıkış akımını 12 A değerinde sınırlayacaktır.",
      "verification": "Test",
      "category": "emn",
      "parent": "SYS-001",
      "satisfiedBy": "Güç Birimi",
      "sources": ["<bağlam paketindeki eleman id>"],
      "rationale": "FMEA: Çıkış gerilimi yok",
      "confidence": 0.82
    }
  ]
}
```

| Alan | Zorunlu | Eşleme |
|---|---|---|
| `text` | evet | gereksinim metni (boşsa satır atlanır ve bildirilir) |
| `level` | hayır | "Alt Sistem" içeriyorsa veya `subsystem` doluysa alt sistem, aksi halde sistem |
| `subsystem` | hayır | alt sistem adı; aynı adlı blok varsa `satisfiedBy` yoksa ona bağlanır |
| `title` | hayır | gereksinim başlığı |
| `verification` | hayır | Test / Analiz / Muayene / Gösterim (virgülle birden fazla) |
| `category` | hayır | `fonk, perf, ara, cevre, emc, guv, bakim, emn, fiz` — kapsama haritasında kullanılır |
| `parent` | hayır | aynı dosyadaki bir önerinin `aresId` değeri, modeldeki eleman id'si **veya** gereksinim kimliği (`SYS-001`) → DeriveReqt |
| `aresId` | hayır | ARES'in kendi kimliği (`SRS-MPERF-001`); koşular arasında yinelenebilir, bu yüzden `id` ayrıca verilir |
| `verificationCriteria` | hayır | "Doğrulama ölçütü" özelliği; test iskeletinde kabul ölçütü |
| `sourceText` | hayır | Müşteri isteri alanı (boşsa) |
| `tbd` | hayır | "TBD / varsayım" özelliği; doluyken doğrulama uyarır |
| `implicit` | hayır | örtük gereksinim işareti |
| `satisfiedBy` | hayır | blok id'si veya adı → Satisfy |
| `sources` | hayır | modelde var olan eleman id'leri; kaynak silinirse öneri "kaynak yok" olur |
| `id` | hayır | kararlı kimlik; yoksa seviye + alt sistem + metinden üretilir |
| `rationale`, `confidence` | hayır | öneri satırında not olarak gösterilir |

Kök nesne yerine doğrudan öneri dizisi ya da ARES'in ham çıktısı (`statement`, `source_text`, `parent_id`… alanlı dizi veya `{requirements: […]}`) de kabul edilir.

## Geri bildirim (`schema: "ares/feedback"`, sürüm 1)

`summary` (kabul, düzenlendi, ret, iptal, bekliyor; `acceptRate`, `untouchedRate`) ve her öneri için: `decision`, `generated`, `final`, `issues[]` (INCOSE bulguları), `openTbd[]`, `trace {parents, children, satisfiedBy, verifiedBy}`, `sourceText`.

## Karşılaştırma raporu ölçütleri

- **Görülen öneri:** sihirbazda bu kaynaktan görülmüş farklı öneri sayısı
- **Kabul oranı:** kabul edilen / görülen
- **Kalite bulgusu / gereksinim:** kabul edilen ve iptal edilmemiş gereksinimlerde INCOSE denetiminin uyarı + hata sayısı ortalaması
- **Bulgusuz oranı:** hiç uyarı/hata almayan gereksinimlerin oranı
- **Kabulden sonra düzenlenen:** metni üretilen metinden farklı olan gereksinimlerin oranı (mühendis düzeltmesi göstergesi)
- **Kapsanan kategori:** kabul edilen gereksinimlerin kapsadığı kategori sayısı
