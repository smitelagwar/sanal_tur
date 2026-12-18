# CHANGELOG.md — Değişiklik Günlüğü

Kullanıcı ve geliştirici açısından anlamlı değişikliklerin kronolojik geçmişi (en yeni kayıt üstte).

---

## [0.2.0-sahne] - 2026-12-18

**Sahne V2** tam ekran mimari katalog açılışı, adlandırılmış kişisel düzen sürümleri, gerçek fark/karşılaştırma akışı ve Canlı Tur hazırlık diyaloğu mevcut 3B Sanal Tur sistemine bağlandı. 16 SHA-256 korumalı çekirdek sahne dosyası değiştirilmedi.

### Eklenen
- **Sahne V2 Açılış & Katalog (`src/app/sanal-tur/sahne/**`, `sahne.module.css`, `src/lib/sanal-tur/*`):** 3B ön yüklemesiz/girişsiz/mikrofonsuz tam ekran oda vitrini, büyük `Mustafa Selvi` tipografisi (çevrimdışı `public/fonts/sahne/*.woff2`), gerçek vektörel kat planı (`plan-svg.ts`), 28 renderlı alt galeri şeridi + büyütme ve çoklu proje arama/dizin yapısı.
- **Ayrık 3B Tur Rotası (`src/app/sanal-tur/proje/[slug]/`):** Geçersiz slug'larda gerçek “Proje bulunamadı” ekranı; 3B sahne (`Interior`) yalnızca `?mod=orijinal|duzenim|surum` ile dinamik yüklenir.
- **Sürüm Yönetimi & Yeni API'ler (`db/migrations/014_selvi_layout_versions.sql`, `src/app/api/sanal-tur/{surumler,canli-baslat,disa-aktar}/`):** Adlandırılmış değişmez sürümler (`Sürüm olarak kaydet`), geri yüklemede otomatik kurtarma kopyası + `409` çakışma koruması, oda bazlı “Ne değişti?” fark dökümü (`layout-diff.ts`), sunucudan Canlı Tur başlatma ve `selvi-layout-v1` JSON dışa aktarım.
- **Ayarlar & Testler (`src/lib/sanal-tur/settings.ts`, `tests/sanal-tur/sahne.test.ts`):** 4 bağlı kullanıcı tercihi (başlangıç ışığı, kontrol ipuçları, son odayı hatırla, galeri-oda eşleşmesi) ve 9 birim testi.

### Değiştirilen
- `src/app/sanal-tur/editor-bar.tsx` & `interior.tsx`: `original` ve `version` modlarında `storage.ts` `connect()` çağrısı tamamen kapatıldı (`PUT /api/sanal-tur` = 0); aynı kamera açısında salt okunur **Orijinal / Seçilen düzen** karşılaştırması ve 3B içi “Sürüm olarak kaydet” diyaloğu eklendi.
- `src/app/api/sanal-tur/route.ts`: Geriye uyumlu `lastRoomId`, `updatedAt`, `hasLayout`, `changeCount`, `ephemeralStorage` alanları eklendi.
- `src/app/sanal-tur/canli/studio.tsx`: Geri dönüş bağlantısı `/sanal-tur?sekme=gorusmelerim` olarak güncellendi.
- `src/lib/aistudio-compat/local-pg.ts`: `014_selvi_layout_versions.sql` otomatik yüklemesi ve PostgreSQL `TIMESTAMPTZ` wire format uyumu eklendi.
- `.env.example`: İsteğe bağlı değişkenler yorum satırına alındı.

---

## [0.1.2-portability-hardening] - 2026-12-18

Bağımsız gerçek Windows PC denetiminde (`smitelagwar/sanal_tur`, commit `d580f4f`) tespit edilen taşınabilirlik, standalone derleme, Windows CRLF ve arşiv koruma iyileştirmeleri. Görsel tasarım ve 3B modeller değiştirilmedi.

### Eklenen
- `src/lib/aistudio-compat/scene-cache.mjs`: `os.tmpdir()`, `SELVI_CACHE_DIR`, çevrimdışı yerel klasör (`SELVI_ASSETS_DIR`) ve alternatif ayna (`SELVI_ASSETS_BASE_URL`) destekli platformlar arası SHA-256 doğrulamalı varlık çözücü.
- `.gitattributes`: Windows Git klonlarında CRLF nedeniyle SHA-256 manifest özetlerinin bozulmasını önleyen `eol=lf` / `binary` kuralları.
- `tests/aistudio-compat/scene-assets.test.ts`: `public/selvi/` güncellendiğinde `/selvi-8ee10db5/*` arşiv korumasını, kapalı-hata `409` davranışını ve çevrimdışı `SELVI_ASSETS_DIR` akışını doğrulayan 3 regresyon testi.
- `package.json`: `playwright`, `esbuild` doğrudan `devDependencies` altına alındı; `test:unit`, `assets:warm`, `assets:verify` betikleri eklendi.

### Düzeltilen
- **Standalone build 503:** `next.config.ts` içine `outputFileTracingIncludes` (`db/migrations/*.sql` + statik sahne JSON/lisansları) ve `local-pg.ts` içine `.next/standalone` uyumlu çoklu yol çözücü eklendi.
- **Eski görüşme koruması:** `scene-assets.ts` / `scene-cache.mjs` içinde `/selvi-8ee10db5/*` isteğinin `public/selvi/` değiştiğinde önbellek ve sabit commit'e bakmadan erken `409` dönmesi düzeltildi.
- **`tests/canli-tur/browser.mjs`:** Doğrudan `public/` okumak yerine `resolveSceneAssetBytes` kullanacak şekilde güncellendi (`ENOENT: public/selvi-8ee10db5/1.webp` giderildi).
- **`tsconfig.json`:** `tests/canli-tur/rtc.ts` dışlaması kaldırıldı; tüm testler `tsc --noEmit` kapsamına alındı.

### Temizlenen
- `tsconfig.tsbuildinfo` kaldırıldı ve `.gitignore`'a eklendi; kullanılmayan şablon dosyaları (`src/hooks/use-mobile.ts`, `src/lib/utils.ts`) ve kullanılmayan paketler (`firebase-tools`, `@google/genai`, `@hookform/resolvers`, `class-variance-authority`, `clsx`, `tailwind-merge`) temizlendi.
- `MIGRATION.md`, `docs/STATUS.md`, `MISTAKES.md`, `DECISIONS.md`, `VERIFICATION.md`, `PROJECT.md` ve `WORK_LOG.md` güncellendi.

---

## [0.1.1-second-brain] - 2026-12-18

### Eklenen
- Üç katmanlı **İkinci Beyin** proje hafızası altyapısı kuruldu: `AGENTS.md`, `MASTER.md`, `docs/STATUS.md` ve `docs/brain/{PREFERENCES,RESTRICTIONS,INSTRUCTIONS,MISTAKES,DECISIONS,ROADMAP,IDEAS,VERIFICATION,WORK_LOG}.md`.
- Çevrimdışı testler için 53 sahne varlığını sabit commit'ten SHA-256 ile doğrulayıp önbelleğe alan `scripts/warm-selvi-cache.mjs` betiği eklendi.

### Düzeltilen
- `src/lib/aistudio-compat/local-pg.ts` içinde `globalThis.fetch` yaması ve tembel (`lazy`) PGlite başlatması eklenerek sunucu yeniden başlatma sonrası `/api/belgeler/hesap/oturum` ucunun `available: false` dönme hatası giderildi.
- Derleme çakışmasına yol açan `src/instrumentation.ts` kalıcı olarak kaldırıldı.

### Değiştirilen
- `PROJECT.md` ve `MIGRATION.md`, tek-kopya SHA-256 doğrulamalı varlık sunumu ve geri entegrasyon ayrıntılarıyla güncellendi. Uygulama arayüzü ve 3B özellikler değiştirilmedi.

---

## [0.1.0-baseline] - 2026-12-18

Ana mühendislik portalından (`smitelagwar/muhendislik-site`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) Google AI Studio ortamına taşınan ilk çalışan başlangıç sürümü.

### Eklenen / Taşınan
- `src/app/sanal-tur/`, `src/app/api/sanal-tur/`, `src/lib/canli-tur/` ve `tests/canli-tur/` (52/52 kaynak dosya) orijinal yolları ve dosya adlarıyla birebir taşındı.
- 3B sahne, doku, kat planı, 28 galeri görseli ve lisans dosyaları (`rooms.json`, `MODELS.txt`, `LICENSE-2.0.txt` + 52 ikili varlık için sabit commit kaynaklı SHA-256 doğrulamalı tek-kopya önbellek sunucusu) aktarıldı; `/selvi/*` ve `/selvi-8ee10db5/*` yolları korundu, manifestteki 69/69 SHA-256 özeti doğrulandı.
- Hesap altyapısının Sanal Tur ve Canlı Tur tarafından kullanılan modülleri (`src/components/belge-hesap/`, `src/lib/belge-hesap/`, `src/app/api/belgeler/hesap/[action]/route.ts`) ve `010`/`012`/`013` SQL geçişleri eklendi.
- `scripts/check-selvi-tour.mjs`, `scripts/check-selvi-editor.ts` ve `tests/canli-tur/` test takımı aktarıldı (37/37 test geçti).

### Uyumluluk
- AI Studio için izole uyumluluk katmanı (`src/lib/aistudio-compat/`) eklendi: `DATABASE_URL` yokken PGlite üzerinde gerçek `010`/`012`/`013` şemalarını çalıştırır; ters proxy / HTTPS iframe altında `__Host-belge-account` (`SameSite=None; Secure; Partitioned`) çerezi ve aynı-kaynak doğrulamasını uyumlu hale getirir.
- Ana sayfa (`src/app/page.tsx`) doğrudan Sanal Tur'u açacak şekilde bağlandı; `/sanal-tur`, `/sanal-tur/canli` ve `/sanal-tur/katil` yolları korundu.
