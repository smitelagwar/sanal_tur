# WORK_LOG.md — Geliştirme Çalışma Günlüğü

Yalnızca anlamlı geliştirme ve doğrulama görevleri kısa ve yapılandırılmış biçimde kaydedilir. Bu dosya ~25 kaydı veya ~200 satırı aştığında eski kayıtlar `docs/archive/WORK_LOG-YYYY-MM.md` altına taşınır.

---

### 2026-12-18 · Sahne V2 Tasarımı ve Gerçek Sistem Entegrasyonu (`0.2.0-sahne`)
- **Ne istendi:** `A-Sahne.md`, 6 referans PNG ve `A-Sahne.html` temel alınarak mevcut 3B Sanal Tur projesine 3B ön yüklemesiz Sahne açılış tasarımını uygulamak; proje/oda seçimi, salt okunur Orijinali gez, adlandırılmış kişisel düzenler, Canlı Tur hazırlık/arşiv, davet ve ayarları sahte kayıt taşımadan gerçek sisteme bağlamak.
- **Neden istendi:** Giriş ve 3B yükleme bariyeri olmadan mimari vitrin deneyimi sunmak, çoklu kişisel düzen sürümü/karşılaştırma ve düzenli Canlı Tur hazırlık akışı eklemek.
- **Ne yapıldı:** Çevrimdışı `Inter Tight Variable` & `Manrope Variable` fontları, gerçek vektörel kat planı, 28 renderlı galeri, `SahneCatalog` + `Projeler`/`Düzenlerim`/`Görüşmelerim`/`Canlı Hazırlık`/`Ayarlar` bileşenleri ve `/sanal-tur/proje/[slug]` dinamik 3B rotası eklendi. `014_selvi_layout_versions.sql` ve `/api/sanal-tur/{surumler,canli-baslat,disa-aktar}` uçlarıyla adlandırılmış sürümler, kurtarma kopyalı geri yükleme (`409` korumalı), oda bazlı gerçek “Ne değişti?” fark dökümü ve aynı kamera açısında `Orijinal ↔ Düzen` karşılaştırma bağlandı; `original`/`version` modlarında `storage.ts` `connect()` tamamen kapatıldı. 3 tur tarayıcı karşılaştırmasında CSS özgüllük, `font` shorthand, Türkçe arama katlama, `local-pg.ts` `TIMESTAMPTZ` wire formatı (`Invalid Date`) ve `<label>` `.secondaryBtn` hizalama hataları giderildi.
- **Nasıl doğrulandı:** `tsc --noEmit` (0 hata), ESLint (22 yeni/değişen dosya, 0 hata), `npm run test:unit` (34/34 geçti, 69/69 SHA-256 dahil), `tsx --test tests/sanal-tur/sahne.test.ts` (9/9 geçti), canlı HTTP API güvenlik/işlev testleri ve 1440/768/390/320 Chromium görsel + etkileşimli doğrulaması (`PUT=0` orijinal mod, 0 `.bin` açılışta, 0 konsol hatası, 0 `Invalid Date`).
- **Açık kalan / not:** `npm run build` + standalone kontrolü (yönetilen `next dev` nedeniyle), gerçek Neon `014` kalıcılığı ve fiziksel telefon/gerçek ağ WebRTC ses testleri temiz/gerçek ortamda doğrulanacak.
- **Etkilenen dosyalar:** `public/fonts/sahne/*`, `db/migrations/014_selvi_layout_versions.sql`, `src/lib/sanal-tur/*`, `src/app/sanal-tur/{page.tsx,sahne.module.css,sahne/*,proje/[slug]/*,interior.tsx,editor-bar.tsx,tour.module.css,canli/studio.tsx}`, `src/app/api/sanal-tur/**`, `src/lib/aistudio-compat/local-pg.ts`, `.env.example`, `tests/sanal-tur/sahne.test.ts`.

### 2026-12-18 · Bağımsız PC Denetimi Sonrası Taşınabilirlik ve Sağlamlaştırma (`0.1.2-portability-hardening`)
- **Ne istendi:** Yeni GitHub deposunun (`smitelagwar/sanal_tur`, `d580f4f`) gerçek Windows PC'de başka bir ajan tarafından incelenmesi sonucu tespit edilen 9 teknik maddeyi değerlendirip düzeltmek ve ek riskleri bağımsız gözle incelemek.
- **Neden istendi:** Ana portala (`muhendislik-site`) geri entegrasyon, Windows/macOS/Linux taşınabilirliği, standalone derleme ve eski görüşme arşivlerinin gelecekte bozulmadan çalışmasını garanti altına almak.
- **Ne yapıldı:** `next.config.ts` (`outputFileTracingIncludes`) + `local-pg.ts` çoklu yol çözücü ile standalone SQL 503 düzeltildi; `.gitattributes` ile Windows CRLF/SHA-256 koruması eklendi; `playwright` ve `esbuild` `devDependencies` altına alınıp `rtc.ts` `tsconfig.json` kapsamına dahil edildi; `scene-cache.mjs` ile platformlar arası önbellek/offline (`SELVI_ASSETS_DIR`, `SELVI_CACHE_DIR`, `SELVI_ASSETS_BASE_URL`, `--out`, `--verify-only`), `browser.mjs` varlık çözümü ve `/selvi-8ee10db5/*` arşiv koruması (erken `409` düzeltmesi + 3 regresyon testi) uygulandı; `tsconfig.tsbuildinfo`, kullanılmayan şablon dosyaları ve gereksiz bağımlılıklar temizlendi; tüm İkinci Beyin belgeleri güncellendi.
- **Nasıl doğrulandı:** AI Studio konteynerinde `tsc --noEmit` (0 hata), ESLint (0 hata), `npm run test:unit` (40/40 geçti), `npm run assets:warm` (53/53 SHA-256) ve 7 canlı rota HTTP 200 (`available: true`) doğrulandı.
- **Açık kalan / not:** Konteynerdeki eski `chrome-headless-shell-1247` ile `playwright@1.66` uyumsuz (`H-011`); güncel standalone çalıştırma ve `tests/canli-tur/browser.mjs` yerel PC'de sonraki çekmede doğrulanacak.
- **Etkilenen dosyalar:** `next.config.ts`, `.gitattributes`, `.gitignore`, `.env.example`, `package.json`, `tsconfig.json`, `src/lib/aistudio-compat/{scene-cache.mjs,scene-assets.ts,local-pg.ts}`, `scripts/{warm-selvi-cache.mjs,check-selvi-tour.mjs}`, `tests/canli-tur/{document.test.ts,browser.mjs}`, `tests/aistudio-compat/scene-assets.test.ts`, `MIGRATION.md`, `PROJECT.md`, `CHANGELOG.md`, `docs/STATUS.md`, `docs/brain/{MISTAKES,DECISIONS,VERIFICATION,WORK_LOG}.md`.

### 2026-12-18 · İkinci Beyin (3 Katmanlı Proje Hafızası) Kurulumu
- **Ne istendi:** Yeni özellik geliştirmeye geçmeden önce proje geçmişini, kullanıcı tercihlerini, kısıtları, hataları, kararları ve doğrulama yöntemlerini koruyan 3 katmanlı Markdown hafıza sistemi kurmak (`T-004`).
- **Neden istendi:** Uzun sohbetler, bağlam özetlemeleri ve model/oturum değişimlerinde bağlam kaybını, tekrar eden hataları ve reddedilen yaklaşımların geri gelmesini önlemek.
- **Ne yapıldı:** Katman 1 (`AGENTS.md`, `MASTER.md`, `docs/STATUS.md`), Katman 2 (`docs/brain/PREFERENCES.md`, `RESTRICTIONS.md`, `INSTRUCTIONS.md`, `MISTAKES.md`, `DECISIONS.md`, `ROADMAP.md`, `IDEAS.md`, `VERIFICATION.md`) ve Katman 3 (`WORK_LOG.md` + güncellenmiş `PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`) sıfırdan ve doğrulanmış proje verileriyle doldurularak oluşturuldu. Uygulama kodu ve UI değiştirilmedi.
- **Nasıl doğrulandı:** Tüm dahili Markdown bağlantılarının ve dosya varlıklarının kontrolü yapıldı; hassas bilgi içermediği doğrulandı.
- **Etkilenen dosyalar:** `AGENTS.md`, `MASTER.md`, `docs/STATUS.md`, `docs/brain/*.md`, `PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`.

### 2026-12-18 · Kapsamlı Geriye Dönük Denetim ve Kalıcılık Düzeltmeleri
- **Ne istendi:** İlk taşıma ve optimizasyon sonrası eksik, gizli hata veya tutarsızlık olup olmadığını baştan sona denetlemek (`T-003`).
- **Neden istendi:** Yeni özellik geliştirmeye geçmeden önce temel altyapıyı tamamen sağlamlaştırmak.
- **Ne yapıldı:** Yeniden başlatmada `available: false` üreten `local-pg.ts` fetch yaması (`globalThis.fetch` + tembel PGlite) düzeltildi; geri yüklenen `src/instrumentation.ts` silindi; `scripts/warm-selvi-cache.mjs` geri kondu; `PROJECT.md` ve `MIGRATION.md` güncellendi.
- **Nasıl doğrulandı:** GitHub `c308961b` ile 52/52 dosya eşleşmesi, 55/55 `/selvi/*` ve 53/53 `/selvi-8ee10db5/*` HTTP 200 taraması, tarayıcıda 7 birim + `/sanal-tur/katil`, ters proxy HTTPS iframe çerezi ve 2 kullanıcılı tam Canlı Tur API akışı (`invites`→`join`→`state`→`access`→`signal`→`changes`→`finish`→arşiv→`import`) doğrulandı.
- **Açık kalan / not:** Paralel `next build` denemesi konteyneri kilitledi (`H-003`); sunucu temiz yeniden başlatılıp 53 varlık önbelleği ısıtıldı ve tüm canlı uçlar `200` / `available: true` olarak doğrulandı.
- **Etkilenen dosyalar:** `src/lib/aistudio-compat/local-pg.ts`, `src/instrumentation.ts` (silindi), `scripts/warm-selvi-cache.mjs`, `PROJECT.md`, `MIGRATION.md`, `CHANGELOG.md`.

### 2026-12-18 · Mustafa Selvi 3B Sanal Tur, Editör ve Canlı Tur Taşıması
- **Ne istendi:** `smitelagwar/muhendislik-site` (`c308961b`) içindeki 3B Sanal Tur, Eşya Düzenleme ve Canlı Tur modüllerini kalite ve geri entegrasyon uyumu bozulmadan AI Studio'ya taşımak (`T-001`, `T-002`).
- **Neden istendi:** Bundan sonraki geliştirmeleri Google AI Studio üzerinde sürdürmek ve doğrulanan değişiklikleri ana portala temiz biçimde geri aktarabilmek.
- **Ne yapıldı:** Tüm kaynak kodlar, SQL geçişleri (`010`/`012`/`013`) ve testler taşındı; 106 MB ikili dosya sorunu SHA-256 doğrulamalı tek-kopya önbellek sunucusuyla (`scene-assets.ts`) çözüldü; izole PGlite (`local-pg.ts`) ve ters proxy çerez uyumu (`request-context.ts`) kuruldu.
- **Nasıl doğrulandı:** 37/37 birim/bütünlük testi (69/69 SHA-256 dahil), `tsc --noEmit` (0 hata) ve gerçek Chromium'da canlı site (`muhendislik-site.vercel.app/sanal-tur`) ile görsel karşılaştırma, 3B editör + kütüphane + otomatik kayıt, galeri, mobil kontroller ve Canlı Tur stüdyosu doğrulandı.
- **Etkilenen dosyalar:** `src/app/sanal-tur/**`, `src/app/api/sanal-tur/**`, `src/lib/canli-tur/**`, `src/lib/belge-hesap/**`, `src/components/belge-hesap/**`, `src/lib/aistudio-compat/**`, `src/app/selvi*/**`, `db/migrations/**`, `scripts/**`, `tests/canli-tur/**`.
