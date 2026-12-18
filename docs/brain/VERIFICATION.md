# VERIFICATION.md — Kalite Kontrol ve Test Rehberi

Her değişiklikte bütün testleri körü körüne çalıştırmak yerine, etkilenen alana göre doğru testleri seç. Gerçek koşulan test sonuçlarıyla henüz doğrulanmayan alanları her zaman birbirinden ayır.

## 1. Gerçek Test Komutları

### Önbellek Hazırlığı (Konteyner yeni başladıysa önce çalıştır — `H-005`)
```bash
node scripts/warm-selvi-cache.mjs
```

### Birim, Bütünlük ve Tip Denetimi
```bash
# 3B sahne, 77 oda başlangıcı, ağ indeksleri, 1.168 hareketli grup (6 test)
node --test scripts/check-selvi-tour.mjs

# 3B eşya düzenleyici kuralları, yüzey/çakışma/grup/kopya (13 test)
./node_modules/.bin/tsx --test scripts/check-selvi-editor.ts

# Canlı Tur ses, belge, 69/69 SHA-256 manifest, mobilya, taşıma ve PGlite DB (18 test)
./node_modules/.bin/tsx --test \
  tests/canli-tur/audio.test.ts \
  tests/canli-tur/document.test.ts \
  tests/canli-tur/furniture.test.ts \
  tests/canli-tur/transport.test.ts \
  tests/canli-tur/db.test.ts

# TypeScript katı tip kontrolü
./node_modules/.bin/tsc --noEmit

# AI Studio uyumluluk dosyaları ESLint kontrolü
./node_modules/.bin/eslint src/lib/aistudio-compat src/app/selvi src/app/selvi-8ee10db5 src/app/layout.tsx src/app/page.tsx
```

### Canlı Sunucu Hızlı Duman Kontrolü
```bash
curl -s -o /dev/null -w "root:%{http_code} " http://localhost:3000/
curl -s -o /dev/null -w "sanal-tur:%{http_code} " http://localhost:3000/sanal-tur
curl -s -o /dev/null -w "canli:%{http_code} " http://localhost:3000/sanal-tur/canli
curl -s -o /dev/null -w "selvi-bin:%{http_code} " http://localhost:3000/selvi/kat-10.bin
curl -s -o /dev/null -w "canli-bin:%{http_code} " http://localhost:3000/selvi-8ee10db5/kat-10.bin
curl -s http://localhost:3000/api/belgeler/hesap/oturum
```
Beklenen: tüm HTTP kodları `200` ve oturum yanıtında `"available":true`.

> **AI Studio kısıtı (`K-009`):** Canlı `next dev` açıkken bu konteynerde `npm run build` veya `compile_applet` çalıştırma.

## 2. Değişiklik Türüne Göre Seçici Test Matrisi

| Değişen Alan | Çalıştırılacak Minimum Kontroller |
|---|---|
| Yalnız Markdown / dokümantasyon | Dahili link kontrolü (uygulama testi gerekmez) |
| 3B sahne, kamera, malzeme, ışık, galeri | `check-selvi-tour.mjs` + `tsc --noEmit` + tarayıcıda görsel kontrol (gündüz/akşam + daire geçişi) |
| Eşya düzenleyici, kütüphane, çarpışma, kayıt | `check-selvi-editor.ts` + `furniture.test.ts` + `tsc --noEmit` + tarayıcıda seç/döndür/kaydet (`Kaydedildi`) |
| Hesap, oturum, çerez, PGlite veya API | `db.test.ts` + `tsc --noEmit` + `oturum` (`available: true`), kayıt/giriş/profil + ters proxy `Origin`/çerez testi |
| Canlı Tur (katman, işaret, davet, WebRTC, arşiv) | `tests/canli-tur/*.test.ts` + `tsc --noEmit` + 2 kullanıcılı API akışı + tarayıcıda stüdyo ve `/sanal-tur/katil` |
| Sahne varlıkları / manifest / sürüm | `warm-selvi-cache.mjs` + `document.test.ts` (69/69 SHA-256) + 55/55 & 53/53 HTTP varlık taraması |
| Geri entegrasyon hazırlığı | Tüm 37 test + `tsc --noEmit` + `MIGRATION.md` fark listesi ve kaynak commit eşleşmesi |

## 3. Sanal Tur ve Canlı Tur Doğrulama Kapsamı (18 Alan)

| # | Alan | Doğrulama Yöntemi | Mevcut Durum (2026-12-18) |
|---|---|---|---|
| 1 | Uygulamanın açılması | `/`, `/sanal-tur`, `/sanal-tur/canli`, `/sanal-tur/katil` HTTP 200 + 0 konsol hatası | **Doğrulandı** |
| 2 | Model ve dokuların yüklenmesi | 55/55 `/selvi/*` ve 53/53 `/selvi-8ee10db5/*` HTTP 200 + 69/69 SHA-256 | **Doğrulandı** |
| 3 | Bütün dairelerin erişilebilirliği | 77 oda başlangıcı testi (`check-selvi-tour.mjs`) + tarayıcıda Kat Holü ve D10–D15 geçişi | **Doğrulandı** |
| 4 | Masaüstü ve mobil gezinme | Chromium 1440×900 / 1280×800 + mobil 390×844 dokunmatik kumanda | **Doğrulandı** (gerçek telefon açık) |
| 5 | Kamera kontrolleri | FPS/fare bakışı, oda geçişi, bakış sıfırlama, akşam/gündüz ışığı | **Doğrulandı** |
| 6 | Mobilya düzenleme | `check-selvi-editor.ts` (13/13) + tarayıcıda eşya seçme, 90° döndürme, 3B önizleme | **Doğrulandı** |
| 7 | Eşya ekleme, silme ve taşıma | Kütüphane modalı, 3B küçük resimler, kopya/sil/geri al birim ve arayüz kontrolü | **Doğrulandı** |
| 8 | Çarpışma ve yüzey kontrolleri | `check-selvi-editor.ts` + `check-selvi-tour.mjs` + `furniture.test.ts` | **Doğrulandı** |
| 9 | Otomatik kayıt | Kayıt sonrası `GET`/`PUT /api/sanal-tur` ve arayüzde `Kaydedildi` durumu | **Doğrulandı** |
| 10 | JSON import/export | `selvi-layout-v1` (editör) ve `canli-tur-v1` (`POST /api/sanal-tur/canli/import` + `document.test.ts`) | **Doğrulandı** |
| 11 | Canlı bağlantı | 2 kullanıcılı `invites` → `join` → `state` → `access` → `signal` uçtan uca HTTP 200 | **Doğrulandı** (aynı sunucu/PGlite) |
| 12 | Kamera senkronizasyonu | `transport.test.ts` + canlı stüdyoda sahne yükleme | **Birim/stüdyo doğrulandı** (2 ayrı fiziksel cihaz açık) |
| 13 | Sesli iletişim | `audio.test.ts` + `Permissions-Policy: microphone=(self)` başlığı | **Birim/başlık doğrulandı** (gerçek mikrofon/TURN açık) |
| 14 | Kullanıcı yetkilendirmesi | `db.test.ts` + ters proxy HTTPS `__Host-belge-account` + davetsiz erişim/iptal kuralları | **Doğrulandı** |
| 15 | Görüşme arşivleri | `finish` (`private`/`places`/`free`) + misafir arşiv okuması + değişmezlik tetikleyicisi | **Doğrulandı** |
| 16 | Performans ve bellek kullanımı | `next dev` bellek izleme + SwiftShader tek daire yükleme süresi | **Kısmi** (gerçek telefon FPS/pil ölçümü açık) |
| 17 | Görsel kalite | Canlı üretim sitesi (`muhendislik-site.vercel.app/sanal-tur`) ile yan yana ekran görüntüsü karşılaştırması | **Doğrulandı** (birebir eşleşme) |
| 18 | Ana projeye geri entegrasyon | GitHub `c308961b` ile 52/52 dosya eşleşmesi + izole `aistudio-compat/` + `MIGRATION.md` | **Hazır** (ana depoda nihai `next build` aktarırken yapılır) |

## 4. Gerçek Ortamda Doğrulanacaklar (Ana Projeye Entegrasyon Ajanı İçin)

> **Ayrım kuralı:** Aşağıdakiler kod hatası değil, AI Studio'nun izole geliştirme ortamı nedeniyle burada fiziksel olarak sınanamayan gerçek ortam kontrolleridir. Bu sınırlamalar nedeniyle hiçbir özellik kaldırılmaz; yeni eklenen özelliklerin gerçek ortam kontrol maddeleri de bu listeye eklenir.

- **Üretim derlemesi (`npm run build`):** `next dev` çalışmayan temiz ortamda ve ana portal (`muhendislik-site`) ile birleştirildikten sonra tam production build + Vercel dağıtım kontrolü.
- **Gerçek PostgreSQL / Neon kalıcılığı:** `010`/`012`/`013` geçişleri, `prepare-belge-account.mjs`, kalıcı oturumlar, şifreleme anahtarı uyumu ve çoklu eşzamanlı yazma (`409` revizyon/epoch) senaryoları.
- **Gerçek cihaz ve ağlarda WebRTC ses + TURN:** Farklı ISS / mobil veri / kurumsal NAT arkasındaki fiziksel Android ve iOS cihazlarda gerçek mikrofon izni, karşılıklı ses enerjisi, susturma, arka plana geçiş, ağ kopması ve yeniden bağlanma.
- **Uzun oturum performansı ve cihaz bellek/pil ölçümü:** Fiziksel telefonlarda 3B FPS, bellek tüketimi, çoklu daire geçişi ve 20+ dakika çoklu katılımcı görüşme kararlılığı.
- **Yayın sonrası sahne bütünlüğü:** Canlı dağıtım URL'lerinde `/selvi/*` ve `/selvi-8ee10db5/*` gerçek HTTP baytlarının manifest SHA-256 özetleriyle eşleşmesi ve yeni sahne sürümü eklendiğinde eski arşivlerin korunması.
