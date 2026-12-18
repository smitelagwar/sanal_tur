# MISTAKES.md — Geçmiş Hatalar ve Tekrar Önleme Kaydı

Her gerçek hata veya ortam tuzağı kök nedeni, kalıcı çözümü ve tekrarını önleyecek kuralıyla (`H-xxx`) kaydedilir. İlgili bir alana dokunmadan önce buradaki kayıtlar incelenir.

---

### H-001 — 106 MB ikili sahne dosyasının AI Studio çalışma dizinini kilitlemesi
- **Bölüm:** `public/selvi/` ve `public/selvi-8ee10db5/` (52 ikili `.bin`/`.webp`/`.png` varlığı)
- **Belirti:** Çalışma dizinine her iki klasörün tam kopyası yazıldığında dosya senkronizasyonu zaman aşımına uğradı.
- **Kök neden:** AI Studio çalışma dizini senkronizasyonu 106 MB (veya tek kopya 53 MB) büyük ikili varlıkları eşitlemekte zorlanıyor; 53 ortak dosya zaten birebir aynıydı.
- **Uygulanan çözüm:** Çalışma dizininde yalnızca küçük JSON ve lisans dosyaları (`rooms.json`, `MODELS.txt`, `LICENSE-2.0.txt`) bırakıldı; 52 ikili varlık `src/lib/aistudio-compat/scene-assets.ts` üzerinden sabit commit (`c308961b`) + SHA-256 doğrulamalı `/tmp/selvi-cache-c308961b` önbelleğinden sunuldu.
- **Etkilenen dosyalar:** `src/lib/aistudio-compat/scene-assets.ts`, `src/app/selvi/[...file]/route.ts`, `src/app/selvi-8ee10db5/[...file]/route.ts`, `scripts/warm-selvi-cache.mjs`.
- **Tekrar önlemi:** Büyük ikili 3B paketleri AI Studio çalışma dizinine doğrudan kopyalama; yeni sahne sürümü üretilirse aynı doğrulamalı önbellek desenini veya ana projede statik `public/` yapısını kullan.
- **Doğrulama:** 55/55 `/selvi/*` ve 53/53 `/selvi-8ee10db5/*` HTTP 200 taraması + 69/69 SHA-256 testi (`tests/canli-tur/document.test.ts`).
- **Durum:** `ÇÖZÜLDÜ`

### H-002 — Yeniden başlatma sonrası `/api/belgeler/hesap/oturum` ucunun `available: false` dönmesi
- **Bölüm:** AI Studio yerel PostgreSQL uyumluluk katmanı (`local-pg.ts`)
- **Belirti:** Sunucu yeniden başlatıldığında `/api/belgeler/hesap/oturum` `{"available":false,"authenticated":false}` döndü ve hesap girişi kapandı.
- **Kök neden:** `local-pg.ts` yalnızca kendi paketindeki `neonConfig.fetchFunction` alanını yamaladı; Next.js Webpack rota parçaları farklı bir `@neondatabase/serverless` kopyası yüklediği için `https://ep-test.invalid/sql` çağrısı gerçek ağa gidip başarısız oldu.
- **Uygulanan çözüm:** `installNeonLocalFetch` içinde hem `neonConfig.fetchFunction` hem `globalThis.fetch` (yalnız `api.invalid` ve `ep-test.invalid` hedefleri için, tek seferlik koruma ile) yamalandı; `PGlite` başlatması ilk SQL sorgusuna kadar tembel (`lazy`) yapıldı.
- **Etkilenen dosyalar:** `src/lib/aistudio-compat/local-pg.ts`.
- **Tekrar önlemi:** `restart_dev_server` sonrası mutlaka `curl -s http://localhost:3000/api/belgeler/hesap/oturum` yanıtında `"available":true` olduğunu doğrula.
- **Doğrulama:** Yeniden başlatma sonrası `available: true` + tam kayıt/oturum/profil ve Canlı Tur API testi.
- **Durum:** `ÇÖZÜLDÜ`

### H-003 — Canlı `next dev` açıkken `npm run build` çalıştırmanın konteyneri kilitlemesi
- **Bölüm:** Derleme ve `src/instrumentation.ts`
- **Belirti:** `npm run build` 17 sn'de Webpack derlemesini bitirdikten sonra `Checking validity of types ...` aşamasında kilitlendi; `RPC::DEADLINE_EXCEEDED` sonrası konteyner geri yüklendi ve dosya sistemi geçici olarak kilitlendi.
- **Kök neden:** (1) İlk sürümde `src/instrumentation.ts` derleme sırasında erken `PGlite()` başlatıyordu; (2) `src/instrumentation.ts` silindikten sonra bile AI Studio konteynerinde çalışan `next dev` ile paralel `next build` `.next` ve alt işçi süreçlerinde çakışıyor.
- **Uygulanan çözüm:** `src/instrumentation.ts` kalıcı olarak silindi, `local-pg.ts` `NEXT_PHASE === "phase-production-build"` sırasında devre dışı bırakıldı ve bu ortamda canlı `next dev` açıkken `npm run build` çalıştırılmaması kısıt olarak kaydedildi (`K-009`).
- **Etkilenen dosyalar:** `src/instrumentation.ts` (silindi), `src/lib/aistudio-compat/local-pg.ts`.
- **Tekrar önlemi:** AI Studio konteynerinde `npx tsc --noEmit` + birim/entegrasyon testleri + canlı HTTP/Playwright kontrolü kullan; `npm run build` komutunu `next dev` çalışırken tetikleme.
- **Doğrulama:** `npx tsc --noEmit` (0 hata) + `next dev` temiz açılış (`http:200`).
- **Durum:** `KISITLI / KONTROL ALTINDA` (Tam `next build` yalnızca `next dev` çalışmayan ayrı ortamda doğrulanabilir.)

### H-004 — `compile_applet` aracının konteyner dosya sistemini kilitlemesi
- **Bölüm:** AI Studio araç ortamı
- **Belirti:** `compile_applet` çağrısı `Script not found "build"` hatası verip ardından oturum boyunca dosya sistemi eşitlemesini kilitledi.
- **Kök neden:** AI Studio konteynerindeki platform aracı uyumsuzluğu (proje `package.json` içinde `build` betiği zaten tanımlı).
- **Uygulanan çözüm:** `compile_applet` yerine doğrudan `npx tsc --noEmit`, ESLint ve birim/tarayıcı testleri kullanıldı.
- **Etkilenen dosyalar:** Yok (araç kullanım kuralı).
- **Tekrar önlemi:** Bu konteynerde `compile_applet` çağırma (`K-009`).
- **Doğrulama:** Tüm doğrudan doğrulama komutları temiz çalışıyor.
- **Durum:** `KONTROL ALTINDA`

### H-005 — Konteyner yeniden başlayınca `/tmp` önbelleğinin boşalması ve çevrimdışı testlerin `ENOENT` vermesi
- **Bölüm:** Çevrimdışı sahne bütünlük testleri (`check-selvi-tour.mjs`, `document.test.ts`)
- **Belirti:** Konteyner yeniden başladıktan sonra doğrudan `node --test scripts/check-selvi-tour.mjs` çalıştırıldığında `/tmp/selvi-cache-c308961b/map.bin` için `ENOENT` alındı.
- **Kök neden:** `/tmp` kalıcı değil; canlı HTTP rotaları eksik dosyayı isteğe bağlı otomatik indirirken, senkron dosya okuyan çevrimdışı testler önbelleğin dolu olmasını bekliyor.
- **Uygulanan çözüm:** 53 sahne varlığını sabit commit'ten indirip SHA-256 doğrulayan `scripts/warm-selvi-cache.mjs` betiği eklendi ve `PROJECT.md` / `VERIFICATION.md` doğrulama sırasının başına kondu.
- **Etkilenen dosyalar:** `scripts/warm-selvi-cache.mjs`, `scripts/check-selvi-tour.mjs`, `tests/canli-tur/document.test.ts`.
- **Tekrar önlemi:** Konteyner yeniden başlatıldıysa çevrimdışı testlerden önce `node scripts/warm-selvi-cache.mjs` çalıştır.
- **Doğrulama:** `node scripts/warm-selvi-cache.mjs` sonrası 6/6 + 13/13 + 18/18 test geçti.
- **Durum:** `ÇÖZÜLDÜ`

### H-006 — `tsc --noEmit` taramasının kurulu olmayan `playwright` paketine takılması
- **Bölüm:** TypeScript yapılandırması (`tsconfig.json`)
- **Belirti:** `tests/canli-tur/rtc.ts` dosyasındaki `playwright` importu nedeniyle `tsc --noEmit` hata verdi.
- **Kök neden:** AI Studio konteynerinde `playwright-cli` global araç olarak var, ancak `playwright` npm paketi `package.json` içinde kurulu değil.
- **Uygulanan çözüm:** `tsconfig.json` `exclude` listesine yalnızca `tests/canli-tur/rtc.ts` eklendi; geri kalan tüm uygulama ve test dosyaları sıkı tip denetiminde bırakıldı.
- **Etkilenen dosyalar:** `tsconfig.json`.
- **Tekrar önlemi:** Geri entegrasyonda ana portalın kendi `tsconfig` dosyasını koru (`MIGRATION.md`).
- **Doğrulama:** `npx tsc --noEmit` 0 hata ile geçiyor.
- **Durum:** `ÇÖZÜLDÜ`
