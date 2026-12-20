# VERIFICATION.md — Kalite Kontrol ve Test Rehberi

Her değişiklikte bütün testleri körü körüne çalıştırmak yerine, etkilenen alana göre doğru testleri seç. Gerçek koşulan test sonuçlarıyla henüz doğrulanmayan alanları her zaman birbirinden ayır.

## 1. Gerçek Test Komutları

### Önbellek Hazırlığı ve Çevrimdışı Paket (Konteyner yeni başladıysa önce çalıştır — `H-005`)
```bash
npm run assets:warm          # OS temp (veya SELVI_CACHE_DIR) önbelleğini ısıtır ve 53/53 SHA-256 doğrular
npm run assets:verify        # Ağ kullanmadan yalnızca yerel/önbellek doğrulaması yapar
node scripts/warm-selvi-cache.mjs --out ./selvi-offline-bundle  # Çevrimdışı klasör üretir (SELVI_ASSETS_DIR ile kullanılır)
```

### Birim, Bütünlük ve Tip Denetimi (40 Test)
```bash
# Tüm birim ve regresyon testleri (6 tur + 13 editör + 18 canlı tur + 3 sahne varlık/arşiv) + Sahne V2 (9 test)
npm run test:unit
./node_modules/.bin/tsx --test tests/sanal-tur/sahne.test.ts

# TypeScript katı tip kontrolü (tests/canli-tur/rtc.ts ve yeni testler dâhil)
./node_modules/.bin/tsc --noEmit

# Sahne, API ve AI Studio uyumluluk dosyaları ESLint kontrolü
./node_modules/.bin/eslint src/lib/aistudio-compat src/lib/sanal-tur src/app/sanal-tur/sahne src/app/api/sanal-tur tests/sanal-tur tests/aistudio-compat
```

*(Yerel PC'de Playwright Chromium kurulduktan sonra: `node --test tests/canli-tur/browser.mjs`)*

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
| Sahne varlıkları / manifest / sürüm | `npm run assets:warm` + `document.test.ts` (69/69 SHA-256) + `tests/aistudio-compat/scene-assets.test.ts` (3/3) + HTTP varlık taraması |
| Geri entegrasyon hazırlığı | `npm run test:unit` (40/40) + `tsc --noEmit` + `MIGRATION.md` fark listesi ve kaynak commit eşleşmesi |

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
| 11 | Canlı bağlantı | AI Studio: 2 kullanıcılı API akışı · Gerçek Windows PC (`d580f4f`): 2 bağımsız Chrome gerçek WebRTC + yeniden bağlanma | **Doğrulandı** (aynı makine / LAN) |
| 12 | Kamera senkronizasyonu | `transport.test.ts` + canlı stüdyo + Windows PC 2 Chrome oturumu | **Doğrulandı** (2 ayrı fiziksel cihaz açık) |
| 13 | Sesli iletişim | `audio.test.ts` + `Permissions-Policy: microphone=(self)` + Windows PC 2 Chrome ses aktarımı | **Yerel PC doğrulandı** (farklı ağ/TURN açık) |
| 14 | Kullanıcı yetkilendirmesi | `db.test.ts` + ters proxy HTTPS `__Host-belge-account` + davetsiz erişim/iptal kuralları | **Doğrulandı** |
| 15 | Görüşme arşivleri | `finish` (`private`/`places`/`free`) + misafir arşiv okuması + değişmezlik tetikleyicisi + `scene-assets.test.ts` | **Doğrulandı** |
| 16 | Performans ve bellek kullanımı | `next dev` bellek izleme + SwiftShader tek daire yükleme süresi | **Kısmi** (gerçek telefon FPS/pil ölçümü açık) |
| 17 | Görsel kalite | Canlı üretim sitesi (`muhendislik-site.vercel.app/sanal-tur`) ile yan yana ekran görüntüsü karşılaştırması | **Doğrulandı** (birebir eşleşme) |
| 18 | Ana projeye geri entegrasyon | GitHub `c308961b` ile 52/52 dosya eşleşmesi + Windows PC `npm run build` (`d580f4f`) + standalone/CRLF düzeltmeleri + `MIGRATION.md` | **Hazır** (güncel standalone + `browser.mjs` PC tekrarı yapılacak) |

## 4. Gerçek Ortamda Doğrulanacaklar (Ana Projeye Entegrasyon Ajanı İçin)

> **Ayrım kuralı:** Aşağıdakiler kod hatası değil, AI Studio'nun izole geliştirme ortamı nedeniyle burada fiziksel olarak sınanamayan gerçek ortam kontrolleridir. Bu sınırlamalar nedeniyle hiçbir özellik kaldırılmaz; yeni eklenen özelliklerin gerçek ortam kontrol maddeleri de bu listeye eklenir.

- **Üretim derlemesi (`npm run build`):** `next dev` çalışmayan temiz ortamda ve ana portal (`muhendislik-site`) ile birleştirildikten sonra tam production build + Vercel dağıtım kontrolü (ana portal `/` rotasına dokunulmadan `/sanal-tur` altında).
- **Gerçek PostgreSQL / Neon kalıcılığı:** `010`/`012`/`013`/`014` geçişleri (`selvi_layout_versions` + `last_room_id`), `prepare-belge-account.mjs`, kalıcı oturumlar, şifreleme anahtarı uyumu ve çoklu eşzamanlı yazma (`409` sürüm/kurtarma kopyası/revizyon) senaryoları.
- **Gerçek cihaz ve ağlarda WebRTC ses + 360° Kot Lazeri + TURN:** Farklı ISS / mobil veri / kurumsal NAT arkasındaki fiziksel Android ve iOS cihazlarda gerçek mikrofon izni, karşılıklı ses enerjisi, susturma, arka plana geçiş, ağ kopması/yeniden bağlanma ve Canlı Turda sunucu 360° Kot Lazeri (`level`) + lazerden sabitleme canlı senkronizasyonu.
- **Uzun oturum performansı ve cihaz bellek/pil ölçümü:** Fiziksel telefonlarda Sahne dokunmatik galeri/çekmece akışı, 3B FPS, bellek tüketimi, çoklu daire geçişi ve 20+ dakika çoklu katılımcı görüşme kararlılığı.
- **Yayın sonrası sahne bütünlüğü:** Canlı dağıtım URL'lerinde `/selvi/*`, `/selvi-8ee10db5/*` ve `/fonts/sahne/*` gerçek HTTP yanıtlarının manifest SHA-256 özetleriyle eşleşmesi ve yeni sahne sürümü eklendiğinde eski arşivlerin korunması.
