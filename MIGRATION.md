# Taşıma ve Geri Entegrasyon Rehberi (MIGRATION)

## Kaynak Bilgisi

- **Kaynak depo:** `https://github.com/smitelagwar/muhendislik-site` (`main` dalı)
- **Taşıma commit kimliği:** `c308961b9d062b8c9453272ed9ab9508417145cc`
- **Sahne sürümü:** `selvi-8ee10db5` (manifest: `src/lib/canli-tur/selvi-8ee10db5.json`)
- **Bütünlük doğrulaması:** 69/69 SHA-256 eşleşti (53 sahne varlığı + 16 çekirdek kaynak/JSON dosyası).

## Birebir (Değiştirilmeden) Alınan Dosyalar

Aşağıdaki dizin ve dosyalar kaynaktan byte-byte değiştirilmeden taşınmıştır:

- `public/selvi/` (55 dosya — `.bin`, `.webp`, `.png`, `rooms.json`, `MODELS.txt`, `LICENSE-2.0.txt`)
- `public/selvi-8ee10db5/` (53 dosya — Canlı Tur sürümlü sahne paketi)
- `src/app/fonts/` (IBM Plex Sans / Mono woff2 ve `IBM-Plex-OFL.txt`)
- `src/app/sanal-tur/**` (tüm 29 dosya: normal tur, editör, kütüphane, Canlı Tur stüdyosu, davet sayfası)
- `src/app/api/sanal-tur/route.ts` ve `src/app/api/sanal-tur/canli/[[...path]]/route.ts`
- `src/lib/canli-tur/**` (tüm 10 dosya)
- `src/components/belge-hesap/{account-provider,account-dialog,account-profile-form,account-trigger}.tsx`
- `src/lib/belge-hesap/{account-draft-cleanup,credentials-schema,formatters,profile-schema}.ts`
- `src/lib/belge-hesap/server/{crypto,profile}.ts`
- `db/migrations/{010_belge_hesap,012_selvi_layout,013_canli_tur}.sql`
- `scripts/{check-selvi-tour.mjs,check-selvi-editor.ts,prepare-belge-account.mjs}`
- `tests/canli-tur/**`

## AI Studio Ortamına Özel Uyarlamalar (İzole Katman)

Geri entegrasyonda kolayca ayrılabilmesi için AI Studio uyarlamaları ayrı dosyalarda tutulmuştur:

1. **İzole yerel veritabanı (`src/lib/aistudio-compat/local-pg.ts`, `src/instrumentation.ts`):**
   - `DATABASE_URL` (veya `VERCEL`) ortam değişkeni tanımlı değilse süreç belleğinde `@electric-sql/pglite` başlatır, `010`/`012`/`013` SQL dosyalarını uygular ve `@neondatabase/serverless` HTTP çağrılarını (`api.invalid`) PGlite'a yönlendirir.
   - Gerçek `DATABASE_URL` veya `VERCEL` tanımlandığında tamamen devre dışı kalır; üretim veritabanına dokunmaz.
   - Not: Bellek içi PGlite verisi sunucu yeniden başlatıldığında sıfırlanır. Kalıcı çok kullanıcılı üretim için gerçek PostgreSQL/Neon ortam değişkenleri (`.env.example`) ve kısıtlı ağlarda WebRTC ses için isteğe bağlı `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL` gerekir.
2. **Ters proxy ve iframe oturum uyumluluğu (`src/lib/aistudio-compat/request-context.ts`):**
   - Cloud Run / AI Studio önizleme iframe'inde `x-forwarded-proto` ve `x-forwarded-host` başlıklarını tanır; HTTPS iframe içinde çerezlerin çalışması için `SameSite=None; Secure; Partitioned`, düz `http://localhost` testlerinde `SameSite=Lax` uygular.
   - Bu yardımcıya yalnızca şu 3 dosyada 1–2 satırlık çağrı eklendi:
     - `src/lib/belge-hesap/server/config.ts` (`ensureLocalPgRuntime` çağrısı)
     - `src/lib/belge-hesap/server/service.ts` (`sessionCookieName` içinde `isHttpsRequest`)
     - `src/app/api/belgeler/hesap/[action]/route.ts` (`authCookieAttributes`)
3. **Bağımsız portal kabuğu ve minimal shim dosyaları:**
   - `src/app/page.tsx`: Ana rotayı doğrudan `src/app/sanal-tur/page.tsx` bileşenine bağlar.
   - `src/app/layout.tsx` & `src/app/globals.css`: Portalın geri kalanını taşımadan IBM Plex yazı tiplerini ve koyu/açık renk değişkenlerini sağlar.
   - `src/lib/belge-ux-config.ts`: `account-draft-cleanup.ts` dosyasının değiştirilmeden derlenmesi için boş belge listeli minimal uyumluluk arayüzü.
   - `src/lib/dokumantasyon/runtime-mode.ts` ve `src/lib/belge-paylasim/request-validation.ts`: Yalnızca Sanal Tur/Hesap tarafından kullanılan `getDatabaseUrl` ve `validateSameOrigin` fonksiyonlarını içerir.
   - `next.config.ts`: AI Studio önizleme iframe'ini engellememek için `X-Frame-Options: SAMEORIGIN` başlığı çıkarıldı; Canlı Tur için `Permissions-Policy: camera=(), microphone=(self), geolocation=()` korundu.
   - Next.js sürümü: AI Studio konteynerindeki mevcut `next@^15.4.9` ve `react@^19.2.1` korundu; `three@0.172.0` kaynak projeyle birebir aynı sürümde kuruldu.

## Ana Projeye Geri Entegrasyon Yöntemi

Bu depoda yapılan yeni geliştirmeleri `muhendislik-site` deposuna geri aktarırken:

1. **Doğrudan kopyalanacak (çekirdek) dizinler:**
   - `src/app/sanal-tur/`
   - `src/app/api/sanal-tur/`
   - `src/lib/canli-tur/`
   - Değişiklik olduysa `public/selvi/`, `public/selvi-8ee10db5/`, `db/migrations/`, `scripts/check-selvi-*`, `tests/canli-tur/`
2. **Geri taşınmayacak (yalnız AI Studio'ya özel) dosyalar:**
   - `src/lib/aistudio-compat/`
   - `src/instrumentation.ts`
   - `src/app/page.tsx`, `src/app/layout.tsx`, `src/app/globals.css`
   - `src/lib/belge-ux-config.ts`, `src/lib/dokumantasyon/runtime-mode.ts`, `src/lib/belge-paylasim/request-validation.ts`
   - `src/lib/belge-hesap/server/{config,service}.ts` ve `src/app/api/belgeler/hesap/[action]/route.ts` üzerindeki AI Studio adaptör satırları (ana projede bunların kendi sürümleri zaten mevcuttur).
3. **Kontrol listesi:**
   - `CHANGELOG.md` ve `package.json` üzerinden yeni eklenen bağımlılıkları kontrol edin.
   - Sahne dosyası değiştiyse yeni sürümlü klasör + manifest oluşturun (`Sanal Tur - Teknik Rehber` Bölüm 4).
   - Ana projede `check-selvi-tour.mjs`, `check-selvi-editor.ts` ve `tests/canli-tur/*.test.ts` testlerini çalıştırın.
