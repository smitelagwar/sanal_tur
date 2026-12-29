# MIGRATION.md — Taşıma ve Ana Projeye Geri Entegrasyon Rehberi

Bu belge, bu AI Studio deposunda geliştirilen **Çoklu 3B Sanal Tur Platform Motorunun** ana mühendislik portalına (`smitelagwar/muhendislik-site` · **İnşa Blog** · `https://muhendislik-site.vercel.app/sanal-tur`) güvenli, eksiksiz ve kayıpsız biçimde geri aktarılması için tek yetkili rehberdir.

## 0. Devir Alan Yapay Zekâ Ajanı İçin Hızlı Entegrasyon Özeti

Kullanıcı sana bu GitHub deposunu verip **"bu GitHub reposunu sanal tur'a entegre et"** dediğinde bilmen gereken her şey:

1. **Bu depo ne amaçla kuruldu?** `smitelagwar/muhendislik-site` içindeki `/sanal-tur` modülü başlangıç temeli olarak alındı; üzerine **Evrensel Çoklu Tur Motoru (`TourPack v1` standardı)** ile **tüm gelecek 3B sanal turlarda ortak kullanılacak platform sistemi** (drop-in `public/tours/<slug>/pack.json` keşfi, evrensel GLB 3B yürüyüş/düzenleyici, otomatik kat planı, Sahne V2 katalog, oyun benzeri FPS eşya taşıma + duvar kenar/yükseklik kılavuzları, görsel parametrik Dolap & Cihaz, Lazer & Ölçüm, Otomatik Metraj, 36 ultra gerçekçi koltuk, Canlı Tur iyileştirmeleri ve `/t/[token]` girişsiz misafir paylaşım + QR sunum kartı) geliştirildi. `mustafa-selvi` bu motorun **referans sahnesidir**; yeni 3B turlar sıfır kod değişikliğiyle `public/tours/<slug>/pack.json` bırakılarak eklenir (`T-007`, `ADR-012`).
2. **Entegrasyon 4 adımda biter:**
   - **Adım A — Ürün dosyalarını kopyala:** Bölüm 6'daki *"Geri Taşınacak Dosyalar"* listesini (`src/app/sanal-tur/**`, `src/app/t/[token]/**`, `src/app/api/sanal-tur/**`, `src/lib/sanal-tur/**`, `src/lib/canli-tur/**`, `public/fonts/sahne/**`, `scripts/tourpack.mjs`, `docs/TOURPACK.md`, `db/migrations/014`, `015` & `016`, `tests/sanal-tur/**`) ana portalın `main` dalına aktar; *"Taşınmaması Gereken"* AI Studio dosyalarını kesinlikle dışarıda bırak.
   - **Adım B — Ana portalda 3 küçük kanca ekle:** Bölüm 6'daki `src/lib/site-auth/policy.ts`, `src/proxy.ts` ve `src/components/site-shell.tsx` satırlarını ekleyerek `/t/[token]` ve `/t/[token]/gorsel` yollarını `/p/[token]`–`/b/[token]` desenine bağla.
   - **Adım C — Veritabanı & ortam:** `014_selvi_layout_versions.sql`, `015_sanal_tur_paylasim.sql` ve `016_tour_pack_layouts.sql` geçişlerini uygula; `NEXT_PUBLIC_SITE_URL=https://muhendislik-site.vercel.app` tanımlı olsun (`qrcode` ve diğer tüm çalışma zamanı paketleri ana portalda zaten mevcut).
   - **Adım D — Doğrula:** Bölüm 7'deki test komutları + `npm run tourpack:validate` + `npm run build` ile sıfır hata doğrula.

## 1. Kaynak ve Temel Sürüm Bilgisi

- **Orijinal GitHub deposu:** `https://github.com/smitelagwar/muhendislik-site` (`main` dalı)
- **Canlı portal ve Sanal Tur adresi:** `https://muhendislik-site.vercel.app` · Sanal Tur: `https://muhendislik-site.vercel.app/sanal-tur` · Marka: `İnşa Blog` *(yönetici giriş bilgileri güvenlik gereği depo/belge dosyalarında tutulmaz)*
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

- **Ana projede zaten bulunan (aynı/uyumlu sürümlerle kurulan) paketler:** `three@0.172.0`, `@types/three@0.172.0`, `zod@^4.4.3`, `bcryptjs@^3.0.3`, `@types/bcryptjs@^2.4.6`, `@neondatabase/serverless@^1.1.0`, `radix-ui@^1.4.3`, `qrcode` (`@types/qrcode` — ana portalda `qrcode` zaten kurulu!), `server-only`, `tsx@^4.20.0`, `playwright@^1.66.1`, `esbuild@^0.28.2`.
- **Yalnız AI Studio yerel veritabanı için eklenen paket:** `@electric-sql/pglite@0.5.10` (ana projeye taşınması gerekmez; testlerde zaten kullanılıyorsa korunabilir).
- **Gerekli ortam değişkeni adları (üretim / gerçek ortam — değerler burada tutulmaz):**
  - Zorunlu (Hesap + Kişisel Düzen + Canlı Tur): `DATABASE_URL`, `BELGE_ACCOUNT_ENABLED`, `CANLI_TUR_ENABLED`, `BELGE_ACCOUNT_PROFILE_KEY`, `BELGE_ACCOUNT_RATE_SALT`.
  - Önerilen (Sosyal Medya OpenGraph/Twitter kartları ve kanonik paylaşım bağlantıları): `NEXT_PUBLIC_SITE_URL=https://muhendislik-site.vercel.app` (tanımlı değilse `VERCEL_PROJECT_PRODUCTION_URL` → `SITE_URL` → `APP_URL` → `https://muhendislik-site.vercel.app` sırasıyla okunur).
  - İsteğe bağlı (kısıtlı ağ/NAT ses aktarımı): `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
  - İsteğe bağlı (yerel/çevrimdışı varlık taşınabilirliği): `SELVI_ASSETS_DIR`, `SELVI_CACHE_DIR`, `SELVI_ASSETS_BASE_URL`.
  - AI Studio şablon değişkenleri (yalnız AI özellik eklenirse): `GEMINI_API_KEY`, `APP_URL`.
- **Değişen API ve veri sözleşmeleri:** **Yok.** `/api/sanal-tur`, `/api/sanal-tur/canli/*`, `/api/belgeler/hesap/*`, `selvi-layout-v1` ve `canli-tur-v1` sözleşmeleri tamamen korundu.

## 5. Değişiklik İzleme (Devir Alacak Ajan İçin Canlı Tablo)

> **Devir bağlamı:** Bu depo yeni bir GitHub deposu olarak paylaşılacak ve ana projeye (`smitelagwar/muhendislik-site`) erişimi olan başka bir yapay zekâ ajanı tarafından entegre edilecektir. Ana proje bu sırada bağımsız ilerlemiş olabileceği için tüm farklar başlangıç commit'ine (`c308961b`) göre burada izlenir; yeni depo adından ve ortamdan bağımsızdır.

- **Ana projeye aktarılacak yeni/değiştirilen ürün dosyaları (başlangıç commit'i `c308961b` sonrası tüm platform geliştirmeleri):**
  - **SQL geçişleri (`db/migrations/`):**
    - `014_selvi_layout_versions.sql` (`selvi_layouts.last_room_id` + `selvi_layout_versions` şifreli adlandırılmış sürüm/kurtarma tablosu; geriye uyumlu)
    - `015_sanal_tur_paylasim.sql` (`sanal_tur_paylasimlar` tablosu — `project_slug` kapsamlı `/t/[token]` kısa misafir paylaşımı, süre, sunum notu, görüntülenme sayacı ve anlık iptal)
    - `016_tour_pack_layouts.sql` (`tour_layouts` tablosu — `belge_account_users(id)` referanslı, tüm yeni `TourPack v1` projeleri için proje bazlı izole şifreli düzen deposu; eski `selvi_layouts` dokunulmadan korunur)
  - **Çevrimdışı fontlar:** `public/fonts/sahne/*.woff2` (`Inter Tight Variable` ve `Manrope Variable`)
  - **Ortak motor kütüphanesi (`src/lib/sanal-tur/` — 34 modül, tamamen taşınabilir):**
    - **TourPack v1 Çoklu Tur Motoru:** `tour-pack.ts` (Zod şeması — `selvi-kat-bin-v1`, `glb-scene-v1`, `gaussian-splat-v1`, `pano-360-v1`; semantik + güvenlik doğrulayıcısı; izole `tourStorageKey` / `tourExportFilename` / `formatTourUnitName`), `tour-pack-server.ts` (`public/tours/<slug>/pack.json` + `roomsFile` güvenli disk keşfi), `packs/mustafa-selvi.pack.ts` (referans paket), `plan-auto.ts` (`auto-rooms` otomatik SVG kat planı), `layout-store.ts` (çoklu proje şifreli düzen deposu yönlendiricisi), `glb-scene-adapter.ts` (Türkçe/İngilizce sabit kabuk vs taşınabilir eşya sınıflandırıcı, yüzey metrajı ve taslak serileştirici)
    - **3 Aşamalı Fotogerçekçilik & 3DGS Motoru:** `archviz-realism.ts` (doğrusal-uzay Cook-Torrance GGX/clearcoat/ACES Filmic + zemin temas gölgeleri), `archviz-post.ts` & `archviz-post-runtime.ts` (5 geçişli WebGL2 GTAO + SSCS + Cross-Bilateral + HDR Bloom + FXAA 3.11 + Jimenez çok sekmeli AO), `hero-furniture-geometry.ts` (120 parça yüksek poligonlu heykelsi mobilya/dekor prosedürel üreticisi), `glb-baked-lighting.ts` (HDR/EXR IBL biçim tespiti + UV2 Cycles lightmap eşleyici + çift difüz korumalı ışık kalibrasyonu), `gaussian-splat.ts` (sıfır bağımlılıklı 32-bayt `.splat` + 3DGS ikili `.ply` ayrıştırıcı, `O(N)` 16-bit counting radix sıralayıcı, `upAxis`/Euler matris ve GLSL 3.00 ES EWA gölgelendiricisi)
    - **3B Maket, Kesintisiz El Kamerası & 360° Gez:** `dollhouse-cinema.ts`, `walkthrough-path.ts`, `pano-walk.ts`
    - Katalog, plan, ayar, fark: `catalog.ts`, `plan-svg.ts`, `settings.ts`, `layout-diff.ts`
    - FPS eşya düzenleyici, canlı geometri sınırları ve ses: `fps-workspace.ts`, `fps-builder.ts`, `fps-audio.ts`, `live-piece-bounds.ts`
    - Parametrik Dolap & Cihaz: `cabinet-catalog.ts`, `cabinet-parametric.ts`, `cabinet-preview.ts`, `cabinet-interaction.ts`, `cabinet-bridge.ts`
    - Lazer & Ölçüm, Metraj ve Koltuk geometrisi: `laser-math.ts`, `metraj-engine.ts`, `sofa-geometry.ts`
    - Kısa `/t/[token]` paylaşım & QR sunum kartı: `share.ts`, `share-store.ts`, `qr-render.ts`
  - **3B Sanal Tur arayüz ve motor modülleri (`src/app/sanal-tur/`):**
    - Sahne V2 katalog & proje girişi: `page.tsx`, `sahne.module.css`, `sahne/*.tsx` (evrensel `plan-svg.tsx`: `svg-paths` / `image` / `auto-rooms`), `proje/[slug]/{page,proje-client}.tsx` (sürücü seçici: `selvi-kat-bin-v1`, `glb-scene-v1`, `gaussian-splat-v1`, `pano-360-v1`)
    - Evrensel 3B / 3DGS / 360° sürücü görüntüleyicileri: `glb-tour-viewer.tsx` (`GLTFLoader` + HDRI/EXR IBL + UV2 baked lightmap + GTAO/SSCS/Bloom + 3B Maket + Otomatik Tur + 360° Gez + metraj), `splat-tour-viewer.tsx` (yerel WebGL2 3D Gaussian Splatting `.splat`/`.ply` görüntüleyici), `pano-tour-viewer.tsx` (`pano-360-v1` dış cephe/daire/plan/film görüntüleyici)
    - Fotogerçekçilik çalışma zamanı & yüksek poligonlu mobilya: `archviz-realism.ts`, `glb-archviz-env.ts`, `hero-furniture.ts`, `hero-furniture-materials.ts`, `sofas.ts`, `sofa-materials.ts`
    - 3B Kuşbakışı Maket, Sinematik Otomatik Tur & 360° Gez katmanları: `dollhouse-engine.ts`, `dollhouse-overlay.tsx`, `dollhouse.module.css`, `cinema-overlay.tsx`, `cinema.module.css`, `pano-walk-overlay.tsx`, `pano-walk.module.css`
    - Çekirdek sahne kabuğu, FPS çalışma alanı & kütüphane: `interior.tsx`, `editor-bar.tsx`, `library.tsx`, `tour.module.css`, `fps-builder-engine.ts`, `fps-builder.module.css`
    - Dolap & Cihaz: `cabinet-engine.ts`, `cabinet-thumb.tsx`, `cabinet-tools.tsx`, `cabinet-tools.module.css`
    - Lazer & Ölçüm + Metraj + Paylaşım/QR modalı: `laser-engine.ts`, `laser-tools.tsx`, `laser-tools.module.css`, `metraj-panel.tsx`, `metraj-panel.module.css`, `share-modal.tsx`, `share-modal.module.css`
    - Canlı Tur geliştirmeleri (`src/lib/canli-tur/{stroke,validate,transport}.ts`, `src/app/sanal-tur/canli/{annotation-layer,hit-test,laser}.ts`, `call.tsx`, `studio.tsx`, `studio.module.css`, `src/app/sanal-tur/katil/page.tsx`)
  - **Girişsiz kısa misafir paylaşım yolları (`src/app/t/[token]/`):**
    - `src/app/t/[token]/page.tsx` ve `src/app/t/[token]/gorsel/route.ts` (`/p/[token]` ve `/b/[token]` ile aynı desende girişsiz 3B sanal tur ve çerezsiz OG önizleme görseli; `.webp`/`.png`/`.jpg` desteği)
  - **API uçları (`src/app/api/sanal-tur/`):** `route.ts`, `paketler/**`, `surumler/**`, `canli-baslat/**`, `disa-aktar/**`, `paylasim/**`
  - **TourPack CLI & Rehber:** `scripts/tourpack.mjs` (`tourpack:validate`, `tourpack:new --driver glb|splat|pano`, `tourpack:manifest` komutları) ve `docs/TOURPACK.md`
  - **Birim testleri (`tests/sanal-tur/` — 18 test dosyası, 130 test):** `photorealism-stage3.test.ts`, `hero-furniture.test.ts`, `archviz-post.test.ts`, `archviz-realism.test.ts`, `pano-walk.test.ts`, `dollhouse-cinema.test.ts`, `walkthrough-path.test.ts`, `tour-pack.test.ts`, `sahne.test.ts`, `share.test.ts`, `fps-builder.test.ts`, `fps-workspace.test.ts`, `live-bounds-and-fixtures.test.ts`, `cabinet-parametric.test.ts`, `cabinet-preview-and-interaction.test.ts`, `laser-tools.test.ts`, `metraj-engine.test.ts`, `sofa-geometry.test.ts`
- **Bilinçli olarak kaldırılan ürün özellikleri / dosyalar:** *(Yok — 16 SHA-256 korumalı dosya, tüm 3B sahne, 1.168 eşya, hesap, Canlı Tur ve `/sanal-tur/katil#davet=...` korundu.)*
- **3B varlık kaynakları ve taşınabilirlik:** Mevcut 53 arşiv (`c308961b`) + 26 kirişli güncel (`a99c10d8`) sahne varlığı ana portalın `public/selvi/` ve `public/selvi-8ee10db5/` klasörleriyle byte-byte aynıdır; yeni eklenen 4 font dosyası (`public/fonts/sahne/*.woff2`) doğrudan depo içindedir (`K-011`).
- **Yeni 3B sanal turları portala ekleme ilkesi (`T-007` / `ADR-012` / `TourPack v1`):** İleride yeni 3B turlar eklendiğinde `npm run tourpack:new -- <slug> --driver glb|splat|pano` ile `public/tours/<slug>/` klasörü oluşturulur, sahne dosyası (`scene.glb` + isteğe bağlı `.hdr`/`.exr`/lightmaps veya `scene.splat`/`.ply`) + kapak görseli eklenir ve `npm run tourpack:manifest -- <slug> && npm run tourpack:validate` çalıştırılır; hiçbir TypeScript kodu düzenlemeden `/sanal-tur` kataloğunda, `/api/sanal-tur/paketler` uçlarında, `tour_layouts` veritabanında ve `/t/[token]` paylaşımlarında otomatik çalışır (ayrıntılar: `docs/TOURPACK.md`).

## 6. Ana Projeye Geri Entegrasyon Haritası

### Geri Taşınacak Dosyalar (Değişiklik Olduğunda)
- `src/app/sanal-tur/**` (not: ana portalın kendi `/` ana sayfasına dokunulmaz; Sahne kataloğu `/sanal-tur` altında çalışır)
- `src/app/t/[token]/**` (girişsiz kısa 3B tur paylaşım sayfası ve OG görsel ucu)
- `src/app/api/sanal-tur/**`
- `src/lib/sanal-tur/**` ve `src/lib/canli-tur/**`
- `public/fonts/sahne/**` (ve varsa eklenen `public/tours/<slug>/**` paketleri)
- `scripts/tourpack.mjs` ve `docs/TOURPACK.md` (`package.json` içine `tourpack:validate`, `tourpack:new`, `tourpack:manifest` betikleri)
- `db/migrations/014_selvi_layout_versions.sql`, `015_sanal_tur_paylasim.sql` ve `016_tour_pack_layouts.sql`
- `tests/sanal-tur/**` (ve değiştiyse `scripts/check-selvi-*`, `tests/canli-tur/`)

### Ana Portalda (`muhendislik-site`) `/t/[token]` İçin Eklenecek 3 Küçük Kanca
`muhendislik-site` site genelinde `src/proxy.ts` + `src/lib/site-auth/policy.ts` giriş kapısı (`/giris`) kullandığı için `/t/[token]` bağlantılarının giriş istemeden açılması adına ana portalda şu 3 nokta eklenir:
1. **`src/lib/site-auth/policy.ts`:** `/p/[token]` ve `/b/[token]` kurallarının hemen altına `SINGLE_SEGMENT_TOUR_SHARE = /^\/t\/[A-Za-z0-9_-]{12,32}$/` (izin ver + `issueTourInviteGate: true` veya `TOUR_SHARE_GATE_COOKIE` ver) ve `TOUR_SHARE_OG_IMAGE = /^\/t\/[A-Za-z0-9_-]{12,32}\/gorsel$/` (`GET`/`HEAD` çerezsiz OG tarayıcılarına izin ver) eklenir; `hasTourInviteGate` aktifken `/selvi/` statik sahne dosyalarına salt okunur `GET` izni verilir.
2. **`src/proxy.ts`:** `pathname.startsWith("/t/")` yollarına `X-Robots-Tag: noindex, nofollow, noarchive` başlığı eklenir (mevcut `/p/` ve `/b/` satırıyla aynı).
3. **`src/components/site-shell.tsx`:** `pathname.startsWith("/t/")` için tam ekran kabuk (Navbar/Footer gizli) tanımlanır (mevcut `/sanal-tur` kuralıyla aynı).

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
