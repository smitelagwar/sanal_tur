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
- **Bölüm:** TypeScript yapılandırması (`tsconfig.json`) ve `package.json`
- **Belirti:** `tests/canli-tur/rtc.ts` dosyasındaki `playwright` importu nedeniyle `tsc --noEmit` hata verdi.
- **Kök neden:** `playwright` ve `esbuild` test bağımlılıkları `package.json` içinde tanımlanmamıştı; geçici çözüm olarak `rtc.ts` `tsconfig.json` `exclude` listesine alınmıştı.
- **Uygulanan çözüm:** `playwright` ve `esbuild` doğrudan `devDependencies` altına eklendi ve `tests/canli-tur/rtc.ts` `tsconfig.json` `exclude` listesinden çıkarıldı.
- **Etkilenen dosyalar:** `package.json`, `tsconfig.json`.
- **Tekrar önlemi:** Testlerin import ettiği paketleri doğrudan `devDependencies` içinde tanımla; test dosyalarını `tsconfig.json` dışında bırakma.
- **Doğrulama:** `npx tsc --noEmit` (`rtc.ts` dahil) 0 hata ile geçiyor.
- **Durum:** `ÇÖZÜLDÜ`

### H-007 — Standalone derlemede SQL geçiş dosyalarının paketlenmemesi (HTTP 503)
- **Bölüm:** `next.config.ts` ve `src/lib/aistudio-compat/local-pg.ts`
- **Belirti:** Gerçek bilgisayarda `npm run build` sonrası `node .next/standalone/server.js` çalıştırıldığında hesap kaydı HTTP `503` döndü.
- **Kök neden:** Next.js standalone çıktı izleyicisi `fs.readFileSync("db/migrations/...")` çağrısındaki SQL dosyalarını otomatik kopyalamadı.
- **Uygulanan çözüm:** `next.config.ts` içine `outputFileTracingIncludes` (`/api/**` için `./db/migrations/*.sql`, `/selvi/**` ve `/selvi-8ee10db5/**` için statik JSON/lisanslar) eklendi; `local-pg.ts` içinde hem `process.cwd()` hem `.next/standalone` kökünü arayan `resolveMigrationPath` yazıldı.
- **Etkilenen dosyalar:** `next.config.ts`, `src/lib/aistudio-compat/local-pg.ts`.
- **Tekrar önlemi:** Dinamik `fs.readFileSync` ile okunan tüm çalışma zamanı dosyalarını `outputFileTracingIncludes` içine ekle.
- **Doğrulama:** `next.config.ts` temiz yükleniyor, `local-pg.ts` 40/40 test + canlı HTTP 200 geçti (standalone çalıştırma gerçek PC'de sonraki çekmede tekrar doğrulanacak).
- **Durum:** `DÜZELTİLDİ (PC STANDALONE DOĞRULAMASI BEKLİYOR)`

### H-008 — Windows Git CRLF dönüşümünün 9 SHA-256 manifest özetini bozması
- **Bölüm:** Git satır sonu ayarları ve `src/lib/canli-tur/selvi-8ee10db5.json`
- **Belirti:** Windows üzerinde `core.autocrlf=true` ile klonlanan depoda `document.test.ts` içindeki 9 metin/kaynak dosyasının SHA-256 özeti uyuşmadı.
- **Kök neden:** Depoda `.gitattributes` yoktu; Windows Git metin dosyalarını CRLF'ye çevirince bayt düzeyindeki SHA-256 değişti.
- **Uygulanan çözüm:** Kök dizine `.gitattributes` eklendi: metin/kod/JSON/SQL/MD dosyalarında `eol=lf`, ikili varlıklarda (`.bin`, `.webp`, `.png`, `.jpg`, `.woff2`) `binary` zorunlu kılındı; 17 manifest metin dosyasının tamamının LF olduğu doğrulandı.
- **Etkilenen dosyalar:** `.gitattributes`.
- **Tekrar önlemi:** SHA-256 doğrulanan metin/JSON/kod dosyalarında asla CRLF kullanma ve SHA-256 doğrulamasını gevşetme (`K-002`).
- **Doğrulama:** 17/17 manifest metin dosyası 0 CRLF; `document.test.ts` 69/69 SHA-256 geçti.
- **Durum:** `ÇÖZÜLDÜ`

### H-009 — `tests/canli-tur/browser.mjs` 79. satırda `ENOENT: public/selvi-8ee10db5/1.webp`
- **Bölüm:** Tarayıcı entegrasyon testi (`tests/canli-tur/browser.mjs`)
- **Belirti:** Gerçek PC'de `browser.mjs` çalıştırıldığında `public/selvi-8ee10db5/1.webp` bulunamadığı için test başarısız oldu.
- **Kök neden:** `browser.mjs`, ikili varlıkları tek-kopya doğrulamalı çözücü yerine doğrudan `public/` altından okuyordu.
- **Uygulanan çözüm:** `browser.mjs`, `/selvi/*` ve `/selvi-8ee10db5/*` istekleri için `src/lib/aistudio-compat/scene-cache.mjs` içindeki `resolveSceneAssetBytes` fonksiyonunu kullanacak şekilde güncellendi.
- **Etkilenen dosyalar:** `tests/canli-tur/browser.mjs`, `src/lib/aistudio-compat/scene-cache.mjs`.
- **Tekrar önlemi:** Yeni testler ikili sahne varlıklarını okurken daima `scene-cache.mjs` çözücüsünü kullanmalı (`public/` varsa doğrudan oradan okur).
- **Doğrulama:** `resolveSceneAssetBytes` 3 yeni regresyon testi ve `/selvi-8ee10db5/1.webp` HTTP 200 ile doğrulandı; `browser.mjs` tam tarayıcı koşusu yerel PC'de doğrulanacak.
- **Durum:** `DÜZELTİLDİ (PC BROWSER.MJS DOĞRULAMASI BEKLİYOR)`

### H-010 — `public/selvi/` güncellendiğinde `/selvi-8ee10db5/*` yolunun erken `409` dönmesi
- **Bölüm:** Sahne varlık sunucusu (`src/lib/aistudio-compat/scene-assets.ts`, `scene-cache.mjs`)
- **Belirti:** `public/selvi/<dosya>` gelecekte yeni modelle değiştiğinde `/selvi-8ee10db5/<dosya>` önce `public/selvi/` okuyup önbelleğe veya sabit commit'e bakmadan hemen `409` dönüyordu.
- **Kök neden:** Sürümlü rota çözüm sırası `public/selvi/` uyuşmazlığında diğer doğrulanmış kaynakları denemeden işlemi kesiyordu.
- **Uygulanan çözüm:** `scene-cache.mjs` çözüm sırası `public/selvi-8ee10db5` → `SELVI_ASSETS_DIR` → önbellek (`SELVI_CACHE_DIR` / `os.tmpdir()`) → hash eşleşiyorsa `public/selvi` → sabit commit (`SELVI_ASSETS_BASE_URL`) olarak düzeltildi; yalnız hiçbir doğrulanmış kaynak yoksa `409`/`503` döner.
- **Etkilenen dosyalar:** `src/lib/aistudio-compat/scene-cache.mjs`, `src/lib/aistudio-compat/scene-assets.ts`, `tests/aistudio-compat/scene-assets.test.ts`.
- **Tekrar önlemi:** Sürümlü sahne yolları canlı `public/selvi/` değişikliklerinden asla etkilenmemeli; regresyon testi (`scene-assets.test.ts`) her değişiklikte koşulmalı.
- **Doğrulama:** `tests/aistudio-compat/scene-assets.test.ts` (3/3 geçti).
- **Durum:** `ÇÖZÜLDÜ`

### H-011 — AI Studio konteynerinde uyumsuz `chrome-headless-shell` ile Playwright çalıştırmanın konteyneri kilitlemesi
- **Bölüm:** AI Studio test ortamı (`tests/canli-tur/browser.mjs`)
- **Belirti:** `playwright@1.66.1`, konteynerdeki eski `/ms-playwright/chromium_headless_shell-1247` ikilisine yönlendirildiğinde süreç asılı kalıp dosya sistemi zaman aşımı üretti.
- **Kök neden:** Playwright istemci sürümü (`1.66` / revizyon 1260) ile konteynerdeki ön kurulu headless shell (1247) protokol uyumsuzluğu.
- **Uygulanan çözüm:** Konteyner yeniden başlatıldı; `tests/canli-tur/browser.mjs` tam tarayıcı koşusunun yalnız uyumlu Chromium bulunan yerel ortamda (`npx playwright install chromium`) çalıştırılması kuralı eklendi.
- **Etkilenen dosyalar:** Yok (ortam kullanım kuralı).
- **Tekrar önlemi:** AI Studio konteynerinde `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` ile uyumsuz `chrome-headless-shell` sürümü başlatma.
- **Durum:** `KONTROL ALTINDA`

### H-012 — `"three"` ile `"three/src/Three.js"` karışık importunun `instanceof T.Mesh` kontrolünü bozması
- **Bölüm:** 3B araç motorları (`src/app/sanal-tur/cabinet-engine.ts`)
- **Belirti:** `Dolap & Cihaz` modunda duvara tıklandığında hiçbir dolap yerleşmedi ve tüm boşluk ölçümleri boş döndü.
- **Kök neden:** `tour.ts` ve diğer tüm 3B modüller `"three/src/Three.js"` kullanırken `cabinet-engine.ts` `"three"` import etmişti; Next.js Webpack ikisini ayrı paket olarak derlediği için `o instanceof T.Mesh` her sahne öğesinde `false` döndü.
- **Uygulanan çözüm:** Import `"three/src/Three.js"` olarak düzeltildi ve tüm nesne kontrolleri `.isMesh`/`.isLine`/`.isLineSegments`/`.isSprite` ile güvenceye alındı.
- **Etkilenen dosyalar:** `src/app/sanal-tur/cabinet-engine.ts`.
- **Tekrar önlemi:** Bu projedeki tüm 3B modüller mutlaka `import * as T from "three/src/Three.js"` kullanmalı ve `instanceof T.Mesh` yerine `.isMesh` kontrolü tercih etmelidir.
- **Doğrulama:** Chromium 3B testinde Vestiyer duvara anında yerleşti ve gerçek cm boşluk ölçümleri (`Tavan +45 cm · Sol 272 cm · Sağ 213 cm`) döndü.
- **Durum:** `ÇÖZÜLDÜ`

### H-013 — 3B tuval tıklamasının `tour.ts` FPS imleç kilidini (`requestPointerLock`) tetiklemesi
- **Bölüm:** 3B araç tuval dinleyicileri (`src/app/sanal-tur/cabinet-tools.tsx`)
- **Belirti:** `Dolap & Cihaz` açıkken duvara tıklamak aynı anda `tour.ts` içindeki `requestPointerLock()` çağrısını tetikleyip üst çubuğu gizledi ve fareyi FPS moduna kilitledi.
- **Kök neden:** `tour.ts` (korumalı dosya) her kısa (`<= 6 px`) `pointerup` olayında FPS kilidi açar; yeni araç kabarcıklanma (bubble) fazında dinleyici bağladığı için olayı durduramadı.
- **Uygulanan çözüm:** `laser-tools.tsx` deseniyle birebir aynı yakalama (`capture: true`) fazında `pointerdown`/`pointerup`/`pointercancel`/`lostpointercapture` dinleyicileri eklendi; kısa tıklamalarda (`<= 6 px`) `releasePointerCapture` + `stopImmediatePropagation()` çağrılırken sürüklemede (`> 6 px`) kamera dönüşü korundu.
- **Etkilenen dosyalar:** `src/app/sanal-tur/cabinet-tools.tsx`.
- **Tekrar önlemi:** 3B tuval üzerinde tıklama işleyen tüm yeni araçlar dinleyicilerini `capture: true` fazında bağlayıp kısa tıklamalarda `stopImmediatePropagation()` uygulamalıdır.
- **Doğrulama:** Chromium 3B testinde duvara tıklandıktan sonra `data-locked="false"` kaldı ve üst menü görünürlüğünü korudu.
- **Durum:** `ÇÖZÜLDÜ`

### H-014 — Hareket ettirilmemiş Selvi mobilyalarının `userData.piece` altında olmaması nedeniyle Dolap çakışmasının kaçırılması
- **Bölüm:** 3B Dolap & Cihaz çakışma motoru (`src/app/sanal-tur/cabinet-engine.ts`)
- **Belirti:** Bir dolap veya cihaz doğrudan salon koltuğunun içine/üstüne yerleştirildiğinde yalnızca duvar mesafeleri ölçülüp yeşil "Sığıyor" sonucu dönüyordu.
- **Kök neden:** Selvi sahnesinde orijinal konumunda duran mobilyalar ayrı `userData.piece` düğümleri yerine bölge geçiş (zone pass) mesh'lerine gömülüdür; `userData.piece` yalnızca editörde taşınmış/kopyalanmış parçalar için üretilir.
- **Uygulanan çözüm:** `cabinet-engine.ts` içine `layout-data.ts` (`items`) kaynaklı oda mobilya sınır kutuları + canlı `userData.piece` kutuları birlikte tarayan OBB çakışma kontrolü eklendi (`furnitureOverlap` + Türkçe eşya adı); düz halılar (`< 8 cm`) ve tavan armatürleri elendi.
- **Etkilenen dosyalar:** `src/app/sanal-tur/cabinet-engine.ts`, `src/lib/sanal-tur/cabinet-parametric.ts`, `tests/sanal-tur/cabinet-parametric.test.ts`.
- **Tekrar önlemi:** Selvi 3B sahnesinde mevcut mobilya yerleşimi veya çakışması kontrol eden araçlar yalnızca `userData.piece` taramakla yetinmemeli, `layout-data.ts` (`items`) verisini canlı taşınan parçalarla birleştirmelidir.
- **Doğrulama:** `cabinet-parametric.test.ts` (32/32) ve Chromium D10 Salon testinde Gardırop doğrudan koltuk üzerine konduğunda kırmızı `"Kanepe ile çakışıyor — başka duvara alın"` uyarısı görsel olarak doğrulandı.
- **Durum:** `ÇÖZÜLDÜ`

### H-015 — `?mod=orijinal → Düzenim` geçişinde ilk eylemin `editor.enable(false)`/`editor.load()` ile silinmesi ve asenkron `editor.add()` iptali
- **Bölüm:** FPS Eşya Düzenleyici (`src/app/sanal-tur/editor-bar.tsx`, `src/app/sanal-tur/library.tsx`, `src/lib/sanal-tur/fps-workspace.ts`)
- **Belirti:** Ana sayfanın varsayılan `?mod=orijinal` bağlantısından girildiğinde ilk `Sol Tık`, `E`, `Q/R`, `C`, `Del` veya katalog ekleme işlemi hiçbir şey olmamış gibi iptal oluyor; ayrıca başka daireden asenkron yüklenen eşyalar (`editor.add`) elde belirmeden kayboluyordu.
- **Kök neden:** (1) `ensureEditable()` `onSwitchToPersonal()` tetikleyip hemen `editor` üzerinde işlem yapıyordu; 1 ms sonra `mode` değişikliğiyle çalışan `useEffect` `editor.enable(false)` ve `editor.load(...)` çağırarak başlamış taşıma/ekleme/döndürme işlemini sıfırlıyordu. (2) `editor.add(id)` asenkron paket yüklerken önce `clear()` çağırdığı için React yeniden çiziminde `shouldEnableDirectDragEditor` `false` dönüp `editor.enable(false)` çağırıyor, yükleme bitince `if (!active) return` ile ekleme sessizce iptal oluyordu.
- **Uygulanan çözüm:** `runEditableAction()` + `pendingActionRef` + `flushPendingAction()` + senkron `liveViewRef` kurularak `?mod=orijinal` veya bulut yüklemesi sırasında gelen ilk eylemler `editor.load()` tamamlandığı anda çalıştırıldı; `addingCountRef` + `startAdd()` + `<Library onAdd={startAdd} />` + `shouldEnableDirectDragEditor(..., pendingAction)` ile asenkron `editor.add()` süresince editörün aktif kalması garanti altına alındı.
- **Etkilenen dosyalar:** `src/app/sanal-tur/{editor-bar.tsx,library.tsx}`, `src/lib/sanal-tur/fps-workspace.ts`, `tests/sanal-tur/fps-workspace.test.ts`.
- **Tekrar önlemi:** Salt okunur (`original`) veya asenkron yükleme halinden düzenlemeye geçerken `editor` mutasyonlarını asla `mode` değişimiyle aynı tick'te çalıştırma; daima `load` tamamlanmasını bekle ve asenkron `editor.add()` bitene kadar `editor.enable(false)` çağırma. (Not: Headless Chromium testlerinde `document.pointerLockElement` aktifken `screenshot` çağrısı CDP'de asılı kalabildiği için ekran görüntüsü almadan önce imleç kilidini kapat.)
- **Doğrulama:** `fps-workspace.test.ts`, `fps-builder.test.ts` ve taze `?mod=orijinal` başlangıçlı Chromium masaüstü (`1280×720`, kilitli + serbest imleç) ve mobil (`390×844`) testlerinde ilk tık/tuşların tamamı doğrulandı.
- **Durum:** `ÇÖZÜLDÜ`

