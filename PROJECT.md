# PROJECT.md — Mustafa Selvi · 3B Sanal Tur ve Canlı Tur

Bu belge projenin yaşayan teknik rehberidir. Hafıza yönetimi için [MASTER.md](./MASTER.md), anlık durum için [docs/STATUS.md](./docs/STATUS.md), ana portala geri aktarım için [MIGRATION.md](./MIGRATION.md) dosyasına bak.

## 1. Amaç ve Kapsam

[smitelagwar/muhendislik-site](https://github.com/smitelagwar/muhendislik-site) mühendislik portalı içerisindeki **3B Sanal Tur**, **3B Eşya Düzenleme Sistemi** ve **Canlı Tur** modüllerinin Google AI Studio üzerinde özgürce geliştirilmesi (tasarım, özellik, model/malzeme ve performans ilerletmeleri) ve ileride yeni bir GitHub deposu üzerinden başka bir yapay zekâ ajanı aracılığıyla ana portala temiz biçimde geri entegre edilmesi.

> **Taşınabilirlik ilkesi:** Bu depodaki tüm geliştirmeler depo adından ve AI Studio konteynerindeki geçici dosyalardan bağımsız çalışacak şekilde tasarlanır; AI Studio uyarlamaları `src/lib/aistudio-compat/` altında izole tutulur ve devir ayrıntıları [MIGRATION.md](./MIGRATION.md) içinde izlenir.

- **Mimari kapsam:** Mustafa Selvi 2. normal katı — 6 daire (`D10`–`D15`) + ortak kat holü (`0`), toplam **77 oda başlangıç konumu**.
- **Sahne Kataloğu (`/`, `/sanal-tur`):** 3B ön yüklemesiz tam ekran oda görseli, gerçek vektörel kat planı, 28 görselli galeri şeridi, çoklu proje seçici altyapısı, `Düzenlerim` ve `Görüşmelerim` çekmeceleri ile `Ayarlar`.
- **Normal Tur & 3B Düzenleyici (`/sanal-tur/proje/[slug]`):** Salt okunur `Orijinali gez`, kişisel düzen (`selvi_layouts`), adlandırılmış değişmez sürümler ve kurtarma kopyaları (`selvi_layout_versions`), aynı kamerada `Orijinal ↔ Düzen` karşılaştırma, oda bazlı “Ne değişti?” fark listesi ve `selvi-layout-v1` JSON dışa aktarım.
- **Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Hazırlık diyaloğu (proje/başlık/başlangıç düzeni/daire/katman seçimi), hesaplı ve davetli çoklu katılımcı oturumları, yönetici kontrollü kamera, WebRTC ses/veri, geçici lazer, Elektrik/Dekorasyon/Şantiye katmanları, kalıcı işaret/çizim/not/bakış kaydı, erişim denetimli arşiv ve `canli-tur-v1` JSON içe/dışa aktarım.

## 2. Teknoloji Yığını ve Temel Bağımlılıklar

- **Framework:** Next.js 15 (AI Studio) / Next.js 16.4.6 uyumlu (Ana portal), React 19, TypeScript 5, Tailwind CSS 4 (ayrıntı: [MIGRATION.md](./MIGRATION.md))
- **3B Motoru:** Three.js `0.172.0`
- **Doğrulama ve Güvenlik:** `zod@^4.4.3`, `bcryptjs@^3.0.3`, AES-256-GCM (`node:crypto`), Web Crypto SHA-256
- **Arayüz Bileşenleri:** `lucide-react`, `radix-ui` (hesap diyaloğu)
- **Veritabanı:** Üretimde PostgreSQL / Neon (`@neondatabase/serverless`); AI Studio'da `DATABASE_URL` yokken aynı SQL geçişlerini çalıştıran izole `@electric-sql/pglite`
- **Test Araçları:** Node test runner (`npm run test:unit`), `tsx`, `playwright`, `esbuild`

## 3. Dosya ve Klasör Yapısı

| Yol | Görevi |
|---|---|
| `src/app/page.tsx` | Bağımsız AI Studio kök rotası — doğrudan `src/app/sanal-tur/page.tsx` bileşenini açar |
| `src/app/sanal-tur/` | Sahne kataloğu (`page.tsx`, `sahne.module.css`, `sahne/*.tsx`), dinamik 3B tur rotası (`proje/[slug]/`), 3B motor (`tour.ts`, `interior.tsx`, `surface.ts`, `shadows.ts`, `contact.ts`), eşya düzenleyici (`editor.ts`, `editor-bar.tsx`, `library.tsx`, `layout-data.ts`, `storage.ts`, `instances.ts`) ve sahne meta verileri (`*.json`) |
| `src/app/sanal-tur/canli/` | Canlı Tur stüdyosu (`studio.tsx`, `call.tsx`), yüzey seçimi (`hit-test.ts`), 3B işaret katmanı (`annotation-layer.ts`), lazer (`laser.ts`) ve SHA-256 doğrulamalı varlık okuyucu (`assets.ts`) |
| `src/app/sanal-tur/katil/` | Davet bağlantısı karşılama ve hesaba bağlama ekranı (`page.tsx`) |
| `src/lib/sanal-tur/` | Proje/oda/galeri kataloğu ve davet doğrulama (`catalog.ts`), vektörel kat planı yolu (`plan-svg.ts`), oda bazlı yerleşim farkı (`layout-diff.ts`), kullanıcı ayarları (`settings.ts`) |
| `src/lib/canli-tur/` | `canli-tur-v1` Zod şeması (`document.ts`), mekânsal/ilişkisel doğrulama (`validate.ts`), WebRTC taşıma (`transport.ts`), ses (`audio.ts`), sahne manifesti (`selvi-8ee10db5.json`), oda ızgarası (`grid.json`), farklar/çizim/eşya bağları (`differences.ts`, `stroke.ts`, `furniture.ts`) ve sunucu servisi (`server/service.ts`) |
| `src/app/api/sanal-tur/` | Kişisel yerleşim (`route.ts`), adlandırılmış sürümler (`surumler/`), sunucudan Canlı Tur başlatma (`canli-baslat/`), `selvi-layout-v1` dışa aktarım (`disa-aktar/`) ve Canlı Tur (`canli/[[...path]]/route.ts`) API uçları |
| `src/components/belge-hesap/`, `src/lib/belge-hesap/`, `src/app/api/belgeler/hesap/[action]/route.ts` | Ortak hesap sağlayıcı, giriş/kayıt/profil diyaloğu, oturum/şifreleme/oran sınırlama servisleri |
| `src/lib/aistudio-compat/`, `src/app/selvi*/[...file]/route.ts` | Yalnızca AI Studio ortamına özgü PGlite (`local-pg.ts`), platformlar arası SHA-256 doğrulamalı varlık çözücü (`scene-cache.mjs`, `scene-assets.ts`) ve ters proxy/iframe çerez katmanı (`request-context.ts`) |
| `public/selvi/`, `public/selvi-8ee10db5/`, `public/fonts/sahne/` | Statik import edilen `rooms.json`, lisanslar ve çevrimdışı Sahne variable fontları (`Inter Tight`, `Manrope`); 52 ikili sahne varlığı AI Studio'da doğrulamalı önbellekten sunulur |
| `db/migrations/` | `010_belge_hesap.sql`, `012_selvi_layout.sql`, `013_canli_tur.sql`, `014_selvi_layout_versions.sql` |
| `scripts/`, `tests/` | Sahne bütünlüğü, editör kuralları, önbellek ısıtma (`warm-selvi-cache.mjs`), Sahne birim testleri (`tests/sanal-tur/`), Canlı Tur test takımı (`tests/canli-tur/`) ve uyumluluk testleri (`tests/aistudio-compat/`) |

## 4. 3B Sahne ve Varlık Mimarisi

- **Geometri paketleri:** `kat-0.bin` (ortak hol) ve `kat-10.bin`–`kat-15.bin` (6 daire). Gzip açılınca 16 baytlık başlık + iki geçişli köşe (24 bayt) ve indeks (4 bayt) dizileri içerir.
- **Mekânsal haritalar:** `rooms.json` (77 başlangıç noktası, açı, alan), `map.bin` (1.190 × 590 hücreli 4 cm yürüme ızgarası), `grid.json` (Canlı Tur belge doğrulama ızgarası), `floor.json` (editör birim sınırları), `plan.png` (kat planı).
- **Dokular ve galeri:** `radiance.webp` (ışık atlası), `panels.webp` (cihaz panelleri), `oakN/walnutN/wallN/linenN/stoneN.webp` (yüzey normal dokuları), `hillside.webp` (dış panorama), `library.webp` (kütüphane küçük resimleri) ve 28 render galerisi görüntüsü (`Salon.webp`, vb.).
- **Bütünlük ve sürümlendirme:** Normal tur `/selvi/*` (18 Aralık 2026 kirişleri açık revizyonu: altı daire ve ortak holde alçıpan bantlar/gizli ışık yuvaları/düz alçıpan tavanlar kaldırıldı, kiriş/perde/duvar ve 22 ıslak hacim clip-in tavanı korundu, spotlar döşemeye taşındı, kaldırılan yüz indeksleri eşya aralıklarını korumak için sıfır alanlı tutuldu), Canlı Tur arşivi `/selvi-8ee10db5/*` yolunu kullanır. `selvi-8ee10db5.json` 53 arşiv varlığı + 16 çekirdek kaynak/JSON dosyası için toplam **69 SHA-256** özeti tutar. `canli/assets.ts` istemcide Web Crypto ile her varlığı doğrular.
- **Lisans kayıtları:** `public/selvi/MODELS.txt` ve `LICENSE-2.0.txt` (MimarKatalog, Poly Haven CC0, NVIDIA USDCraft Apache-2.0).

## 5. Veri Akışı, Hesaplar ve Kalıcılık

1. **Hesap ve oturum (`010_belge_hesap.sql`):** `POST /api/belgeler/hesap/{kayit|giris|cikis}`, `GET /oturum`, `GET/PUT /profil`. Parolalar `bcryptjs`, profil/yerleşim/görüşme yükleri AES-256-GCM ile şifrelenir; oturum çerezi `HttpOnly` ve aynı-kaynak (`validateSameOrigin`) korumalıdır.
2. **Kişisel eşya düzeni (`012_selvi_layout.sql`):** `storage.ts`, yerel taslağı (`selvi.v1.<owner>`) `GET/PUT /api/sanal-tur` ile sunucu sürümüyle eşler; çakışmada `409` döner. Dışa aktarılan `selvi-layout-v1` dosyası görüşme belgesinden ayrıdır.
3. **Canlı Tur ve arşiv (`013_canli_tur.sql`):**
   - `POST /api/sanal-tur/canli` yeni canlı oturum (`id`, `host` anahtarı) başlatır.
   - `invites` tek kullanıcılı 7 günlük davet üretir; `/sanal-tur/katil#davet=...` fragment'ı temizleyip `POST /join` ile hesaba bağlar.
   - `changes` ve `finish` komutları `operationId`, `baseRevision`, `epoch` ve yönetici anahtarıyla tekil revizyon üretir; kapalı belge SQL tetikleyicisiyle değişmez kılınır (`private`, `places`, `free` inceleme politikaları).
   - `POST /import` bitmiş `canli-tur-v1` JSON belgesini (en fazla 2 MiB) bağımsız kapalı arşiv olarak hesaba alır.
4. **WebRTC ses ve gerçek zamanlı taşıma:** `POST /access` uç kimliği, bilet ve ICE (STUN + isteğe bağlı `TURN_*`) verir; `POST /signal` şifreli SDP, akran listesi, revizyon, susturma ve P2P kurulamadığında küçük veri yedeğini taşır. Kamera kareleri veritabanına yazılmaz; ses/video kaydedilmez.

## 6. Çalıştırma ve Doğrulama

- AI Studio geliştirme sunucusu port `3000` üzerinde `next dev` ile otomatik yönetilir.
- Ortam değişkenleri şablonu `.env.example` içindedir (`DATABASE_URL` boş bırakılırsa AI Studio'da izole bellek içi PGlite otomatik devreye girer).
- Gerçek test komutları ve etki bazlı doğrulama matrisi için [docs/brain/VERIFICATION.md](./docs/brain/VERIFICATION.md) dosyasına bak.
