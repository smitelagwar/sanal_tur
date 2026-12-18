# MIGRATION.md — Taşıma ve Ana Projeye Geri Entegrasyon Rehberi

Bu belge, bu AI Studio deposunda geliştirilen değişikliklerin ana mühendislik portalına (`smitelagwar/muhendislik-site`) güvenli ve kayıpsız biçimde geri aktarılması için tek yetkili rehberdir.

## 1. Kaynak ve Temel Sürüm Bilgisi

- **Orijinal GitHub deposu:** `https://github.com/smitelagwar/muhendislik-site` (`main` dalı)
- **Kaynak commit kimliği:** `c308961b9d062b8c9453272ed9ab9508417145cc`
- **İlk taşınan sürüm:** `0.1.0-baseline` (2026-12-18) · Güncel: `0.2.0-sahne`
- **Sahne sürümü:** `selvi-8ee10db5` (manifest: `src/lib/canli-tur/selvi-8ee10db5.json` — 69/69 SHA-256 doğrulandı)
- **Çerçeve sürüm uyumu (AI Studio vs Ana Portal):**
  - Ana portal (`muhendislik-site`): `next 16.4.6`, `react 19.2.3`, `react-dom 19.2.3`, `three 0.172.0`.
  - AI Studio geliştirme deposu: `next ^15.4.9` (`15.5.x`), `react ^19.2.1`, `react-dom ^19.2.1`, `three 0.172.0`.
  - **Neden Next 15 korunuyor?** AI Studio yönetilen geliştirme şablonu `next@15` ve `DISABLE_HMR` için `webpack:` kancasına bağlıdır; Next 16 varsayılan Turbopack davranışı ve kaldırılan `eslint.ignoreDuringBuilds` alanı bu ortamın dev sunucusunu bozabilir. 42 çekirdek ürün dosyasının tamamı Next 16.4.6 / React 19.2.3 ile uyumludur (ana portalda birebir çalışır); geri entegrasyonda ana portalın kendi `package.json` Next/React sürümleri korunur.

## 2. Orijinal Dosya Yolları (Birebir Korunan Çekirdek)

Aşağıdaki dizin ve dosyalar kaynaktan orijinal yolları ve dosya adlarıyla birebir taşınmıştır (52/52 kaynak dosya eşleşmesi doğrulandı):

- `src/app/sanal-tur/**` (29 dosya — 16 manifest-özetli kaynak/JSON dosyası byte-byte aynı)
- `src/app/api/sanal-tur/route.ts` ve `src/app/api/sanal-tur/canli/[[...path]]/route.ts`
- `src/lib/canli-tur/**` (10 dosya)
- `src/app/fonts/` (IBM Plex Sans / Mono woff2 ve `IBM-Plex-OFL.txt`)
- `src/components/belge-hesap/{account-provider,account-dialog,account-profile-form,account-trigger}.tsx`
- `src/lib/belge-hesap/{account-draft-cleanup,credentials-schema,formatters,profile-schema}.ts`
- `src/lib/belge-hesap/server/{crypto,profile}.ts`
- `db/migrations/{010_belge_hesap,012_selvi_layout,013_canli_tur}.sql`
- `scripts/{check-selvi-editor.ts,prepare-belge-account.mjs}` ve `tests/canli-tur/**` (yalnız aşağıda belirtilen 2 test dosyasında yedek önbellek satırı var)
- `public/selvi/{rooms.json,MODELS.txt,LICENSE-2.0.txt}` ve `public/selvi-8ee10db5/rooms.json`

## 3. AI Studio Ortamına Özel İzole Uyarlamalar

1. **Tek-kopya, platformlar arası SHA-256 doğrulamalı sahne varlığı sunumu (`src/lib/aistudio-compat/scene-cache.mjs`, `scene-assets.ts`, `src/app/selvi/[...file]/route.ts`, `src/app/selvi-8ee10db5/[...file]/route.ts`, `scripts/warm-selvi-cache.mjs`):**
   - AI Studio dosya eşitleme sınırını aşmamak için 52 ikili varlık (~53 MB × 2 = 106 MB) çalışma dizinine yazılmaz.
   - `public/selvi/` ve `public/selvi-8ee10db5/` altında statik import edilen `rooms.json` ve lisans dosyaları tutulur; ikili varlıklar `os.tmpdir()` (veya `SELVI_CACHE_DIR`), tamamen çevrimdışı yerel klasör (`SELVI_ASSETS_DIR`), ya da sabit commit'ten (`c308961b`, alternatif ayna: `SELVI_ASSETS_BASE_URL`) indirilip SHA-256 ile doğrulanarak sunulur.
   - `/selvi-8ee10db5/*` çözümü önce tüm doğrulanmış kaynakları (`public/selvi-8ee10db5` → `SELVI_ASSETS_DIR` → önbellek → hash eşleşiyorsa `public/selvi` → sabit commit) dener; böylece ileride `public/selvi/` güncellense bile eski görüşme arşivleri erken `409` vermez, ancak hiçbir doğrulanmış kaynak yoksa kapalı-hata (`409`/`503`) döner.
   - `scripts/warm-selvi-cache.mjs` çevrimdışı paket çıkarmak için `--out <klasör>` ve doğrulama için `--verify-only` destekler.
   - **Model/varlık farkı:** Yok. Tüm geometriler, dokular, çözünürlükler ve SHA-256 özetleri ana projeyle byte-byte aynıdır.
2. **İzole, tembel PGlite yerel veritabanı ve standalone uyumu (`src/lib/aistudio-compat/local-pg.ts`):**
   - `DATABASE_URL` ve `VERCEL` yokken ilk SQL sorgusunda bellek içi `@electric-sql/pglite` başlatır, gerçek `010`/`012`/`013` SQL dosyalarını uygular (hem normal kök hem `.next/standalone` yolunu destekler) ve `@neondatabase/serverless` isteklerini (`ep-test.invalid`, `api.invalid`) `globalThis.fetch` + `neonConfig.fetchFunction` üzerinden PGlite'a yönlendirir.
   - `NEXT_PHASE === "phase-production-build"` veya gerçek `DATABASE_URL`/`VERCEL` varlığında tamamen devre dışı kalır.
   - **Veritabanı şema farkı:** Yok. `010`, `012`, `013` SQL dosyaları değiştirilmemiştir.
3. **Ters proxy HTTPS ve iframe oturum uyumu (`src/lib/aistudio-compat/request-context.ts`):**
   - `x-forwarded-proto` / `x-forwarded-host` başlıklarını tanır; HTTPS iframe'de `__Host-belge-account` için `SameSite=None; Secure; Partitioned`, düz `http://localhost` için `SameSite=Lax` uygular.
   - Yalnız şu 3 dosyada 1–2 satırlık çağrı eklendi:
     - `src/lib/belge-hesap/server/config.ts` (`ensureLocalPgRuntime`)
     - `src/lib/belge-hesap/server/service.ts` (`sessionCookieName` → `isHttpsRequest`)
     - `src/app/api/belgeler/hesap/[action]/route.ts` (`authCookieAttributes`)
4. **Bağımsız kabuk, shim, CRLF ve yapılandırma farkları:**
   - `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css` (ana portal kabuğu olmadan tek başına çalıştırma).
   - `src/lib/belge-ux-config.ts`, `src/lib/dokumantasyon/runtime-mode.ts`, `src/lib/belge-paylasim/request-validation.ts` (minimal uyumluluk shim'leri).
   - `.gitattributes`: Windows Git klonlarında CRLF dönüşümünün 9+ SHA-256 manifest özetini bozmasını önlemek için metin/kod/JSON dosyalarında `eol=lf`, ikili varlıklarda `binary` zorunlu kılar.
   - `next.config.ts`: AI Studio iframe'i için `X-Frame-Options` çıkarıldı; `serverExternalPackages: ["@electric-sql/pglite"]` ve standalone derlemede SQL geçişlerinin/statik JSON'ların paketlenmesi için `outputFileTracingIncludes` eklendi; `/sanal-tur/canli` ve `/sanal-tur/katil` için `Permissions-Policy: camera=(), microphone=(self), geolocation=()` korundu.
   - `tsconfig.json`: `@/* -> ./src/*` eşlemesi eklendi; `playwright` ve `esbuild` doğrudan `devDependencies` altına alındığı için `tests/canli-tur/rtc.ts` dışlaması kaldırıldı (tüm testler `tsc --noEmit` kapsamında).
   - `scripts/check-selvi-tour.mjs`, `tests/canli-tur/document.test.ts` ve `tests/canli-tur/browser.mjs`: Fiziksel dosya `public/` altında yoksa `scene-cache.mjs` doğrulamalı çözücüsünü kullanır (ana projede `public/` önceliklidir).

## 4. Eklenen Bağımlılıklar, Ortam Değişkenleri ve Veri Sözleşmeleri

- **Ana projede zaten bulunan (aynı/uyumlu sürümlerle kurulan) paketler:** `three@0.172.0`, `@types/three@0.172.0`, `zod@^4.4.3`, `bcryptjs@^3.0.3`, `@types/bcryptjs@^2.4.6`, `@neondatabase/serverless@^1.1.0`, `radix-ui@^1.4.3`, `server-only`, `tsx@^4.20.0`, `playwright@^1.66.1`, `esbuild@^0.28.2`.
- **Yalnız AI Studio yerel veritabanı için eklenen paket:** `@electric-sql/pglite@0.5.10` (ana projeye taşınması gerekmez; testlerde zaten kullanılıyorsa korunabilir).
- **Gerekli ortam değişkeni adları (üretim / gerçek ortam — değerler burada tutulmaz):**
  - Zorunlu (Hesap + Kişisel Düzen + Canlı Tur): `DATABASE_URL`, `BELGE_ACCOUNT_ENABLED`, `CANLI_TUR_ENABLED`, `BELGE_ACCOUNT_PROFILE_KEY`, `BELGE_ACCOUNT_RATE_SALT`.
  - İsteğe bağlı (kısıtlı ağ/NAT ses aktarımı): `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
  - İsteğe bağlı (yerel/çevrimdışı varlık taşınabilirliği): `SELVI_ASSETS_DIR`, `SELVI_CACHE_DIR`, `SELVI_ASSETS_BASE_URL`.
  - AI Studio şablon değişkenleri (yalnız AI özellik eklenirse): `GEMINI_API_KEY`, `APP_URL`.
- **Değişen API ve veri sözleşmeleri:** **Yok.** `/api/sanal-tur`, `/api/sanal-tur/canli/*`, `/api/belgeler/hesap/*`, `selvi-layout-v1` ve `canli-tur-v1` sözleşmeleri tamamen korundu.

## 5. Değişiklik İzleme (Devir Alacak Ajan İçin Canlı Tablo)

> **Devir bağlamı:** Bu depo yeni bir GitHub deposu olarak paylaşılacak ve ana projeye (`smitelagwar/muhendislik-site`) erişimi olan başka bir yapay zekâ ajanı tarafından entegre edilecektir. Ana proje bu sırada bağımsız ilerlemiş olabileceği için tüm farklar başlangıç commit'ine (`c308961b`) göre burada izlenir; yeni depo adından ve ortamdan bağımsızdır.

- **Ana projeye aktarılacak yeni/değiştirilen ürün dosyaları (`0.2.0-sahne`):**
  - `db/migrations/014_selvi_layout_versions.sql` (`selvi_layouts.last_room_id` + `selvi_layout_versions` tablosu; katkısız/geriye uyumlu)
  - `public/fonts/sahne/*.woff2` (çevrimdışı `Inter Tight Variable` ve `Manrope Variable`)
  - `src/lib/sanal-tur/{catalog,layout-diff,plan-svg,settings}.ts`
  - `src/app/sanal-tur/page.tsx`, `src/app/sanal-tur/sahne.module.css`, `src/app/sanal-tur/sahne/*.tsx`
  - `src/app/sanal-tur/proje/[slug]/{page,proje-client}.tsx`
  - `src/app/sanal-tur/{interior.tsx,editor-bar.tsx,tour.module.css}` ve `src/app/sanal-tur/canli/studio.tsx` (1 geri link satırı)
  - `src/app/api/sanal-tur/route.ts` ve `src/app/api/sanal-tur/{surumler,canli-baslat,disa-aktar}/**`
  - `tests/sanal-tur/sahne.test.ts`
- **Bilinçli olarak kaldırılan ürün özellikleri / dosyalar:** *(Yok — 16 SHA-256 korumalı dosya, tüm 3B sahne, 1.168 eşya, hesap, Canlı Tur ve `/sanal-tur/katil#davet=...` korundu.)*
- **3B varlık kaynakları ve taşınabilirlik:** Mevcut 53 sahne varlığı `c308961b` commit'indeki `public/selvi/` ile byte-byte aynıdır; yeni eklenen 4 font dosyası (`public/fonts/sahne/*.woff2`) doğrudan depo içindedir (`K-011`).

## 6. Ana Projeye Geri Entegrasyon Haritası

### Geri Taşınacak Dosyalar (Değişiklik Olduğunda)
- `src/app/sanal-tur/**` (not: ana portalın kendi `/` ana sayfasına dokunulmaz; Sahne kataloğu `/sanal-tur` altında çalışır)
- `src/app/api/sanal-tur/**`
- `src/lib/sanal-tur/**` ve `src/lib/canli-tur/**`
- `public/fonts/sahne/**`
- `db/migrations/014_selvi_layout_versions.sql` (ve yeni geçişler)
- `tests/sanal-tur/**` (ve değiştiyse `scripts/check-selvi-*`, `tests/canli-tur/`)

### Ana Projeye Taşınmaması Gereken (AI Studio'ya Özel) Dosyalar
- `src/lib/aistudio-compat/` ve `tests/aistudio-compat/scene-assets.test.ts`
- `src/app/selvi/[...file]/route.ts`, `src/app/selvi-8ee10db5/[...file]/route.ts`, `scripts/warm-selvi-cache.mjs`
- `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `next.config.ts`, `tsconfig.json`, `metadata.json`
- `src/lib/belge-ux-config.ts`, `src/lib/dokumantasyon/runtime-mode.ts`, `src/lib/belge-paylasim/request-validation.ts`
- `src/lib/belge-hesap/server/{config,service}.ts` ve `src/app/api/belgeler/hesap/[action]/route.ts` üzerindeki AI Studio adaptör satırları
- `scripts/check-selvi-tour.mjs`, `tests/canli-tur/document.test.ts` ve `tests/canli-tur/browser.mjs` içindeki `scene-cache.mjs` yedek çağrıları (ana projede statik `public/` doğrudan yeterlidir)
- İkinci Beyin yönetim belgeleri (`AGENTS.md`, `MASTER.md`, `docs/*`) — ana portalın kendi belge yapısıyla çakışmaması için yalnız bilinçli kararla aktarılır
- *Not:* `.gitattributes` (LF kuralı) Windows geliştirme ortamları için ana portala da faydalıdır; mevcutsa birleştirilebilir.

## 7. Geri Entegrasyon Adımları ve Gerçek Ortam Doğrulamaları

1. `CHANGELOG.md`, `docs/brain/DECISIONS.md` ve Bölüm 5 üzerinden başlangıç commit'inden (`c308961b`) sonra yapılan tüm ürün değişikliklerini, yeni bağımlılıkları ve SQL geçişlerini incele.
2. Ana projedeki güncel `main` ile üç yönlü (başlangıç `c308961b` ↔ bu depo ↔ ana proje güncel `main`) fark karşılaştırması yaparak yalnız "Geri Taşınacak Dosyalar" kapsamını aktar; AI Studio uyumluluk dosyalarını dahil etme.
3. 3B sahne veya `selvi-8ee10db5.json` içindeki 16 dosyadan biri değiştiyse yeni sürümlü sahne klasörü + manifest oluştur (eski `public/selvi-8ee10db5/` arşivler için korunur; not: `document.ts` şu an `z.literal("selvi-8ee10db5")` kullandığı için v2 çıktığında çoklu sürüm kayıt haritasına geçilmelidir).
4. Ana projede yerel + üretim kabul doğrulamalarını çalıştır:
   ```bash
   node --test scripts/check-selvi-tour.mjs
   node --import tsx --test scripts/check-selvi-editor.ts
   node --import tsx --test tests/canli-tur/*.test.ts
   npm run build
   ```
   *(Standalone çalıştırma kullanılıyorsa Next.js gereği `.next/static` klasörünü `.next/standalone/.next/static` altına kopyalamayı unutma.)*
5. Gerçek ortamda tamamlanacak ek kontroller (fiziksel cihaz mikrofon/WebRTC/TURN, gerçek Neon kalıcılığı, çoklu cihaz dayanıklılığı, yayın sonrası HTTP bayt/SHA-256) için [docs/brain/VERIFICATION.md](./docs/brain/VERIFICATION.md) Bölüm 4'e bak.
