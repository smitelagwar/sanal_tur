# DECISIONS.md — Teknik ve Tasarımsal Kararlar (ADR)

Projenin önemli mimari ve tasarımsal kararları kısa ADR kayıtları halinde tutulur.

---

### ADR-001 — Yürüyüşte mobilyadan geçiş ile eşya yerleştirme çarpışmasının ayrılması
- **Tarih:** 2026-12-14 / 2026-12-16 (Ana portal kararı, korundu)
- **Karar:** Kullanıcı odalarda yürürken mobilyaların içinden geçebilir; mobilya yerleştirme çarpışma ve yüzey sınırları (`layout-data.ts`, `editor.ts`, `floor.json`) ayrı denetlenir.
- **Gerekçe:** Dar alanlarda ve mobilya arkasında sıkışmadan oda incelenebilmesi, ancak dolap/mobilya yerleşiminin fiziksel sınırlara uyması gerekir.
- **Alternatifler:** Yürüyüşü de mobilya kutularıyla engellemek (küçük banyo/mutfaklarda gezinmeyi kilitlediği için reddedildi).
- **Etkilenen bölümler:** `src/app/sanal-tur/tour.ts`, `editor.ts`, `layout-data.ts`, `public/selvi/map.bin`.
- **Yeniden değerlendirme koşulu:** Kullanıcı gerçekçi çarpışmalı gezinme modu isterse isteğe bağlı seçenek olarak düşünülebilir.

### ADR-002 — Üç bağımsız düzen modeli (Kişisel düzen · Canlı görüşme · Arşiv)
- **Tarih:** 2026-12-17 / 2026-12-18 (Ana portal kararı, korundu)
- **Karar:** Normal tur kişisel düzeni (`selvi-layout-v1`, `selvi_layouts`), canlı görüşme (`canli-tur-v1`, `tour_sessions` canlı) ve kapalı arşiv (`tour_sessions` kapalı) birbirinden yalıtılır.
- **Gerekçe:** Kullanıcının ertesi gün normal turda yaptığı mobilya değişikliği dünkü usta görüşmesinin kaydını bozmamalıdır; kişisel yerleşim JSON'u yanlışlıkla görüşme diye içe aktarılmamalıdır.
- **Alternatifler:** Tek ortak yerleşim tablosu (arşiv güvenilirliğini bozduğu için reddedildi).
- **Etkilenen bölümler:** `storage.ts`, `src/app/api/sanal-tur/route.ts`, `src/lib/canli-tur/document.ts`, `validate.ts`, `db/migrations/012` ve `013`.
- **Yeniden değerlendirme koşulu:** Kişisel JSON'u doğrudan geri yükleme özelliği istenirse ayrı açık onaylı akış olarak eklenebilir.

### ADR-003 — Canlı Tur: Hesaplı yetki + WebRTC P2P + Neon HTTP sinyalleşme
- **Tarih:** 2026-12-18 (Ana portal kararı, korundu)
- **Karar:** Canlı Tur mevcut Belgeler hesabı, tek kullanıcılı davetler, mühendis kontrollü kamera, geçici usta lazeri ve WebRTC P2P ses/veri kanalı + `/api/sanal-tur/canli/{id}/signal` HTTP sinyalleşmesi ile çalışır.
- **Gerekçe:** Ek harici sunucu/abonelik (LiveKit) bağımlılığı olmadan Next.js + PostgreSQL/Neon altyapısı üzerinde çalışabilmek; doğrudan P2P kurulamazsa küçük veri yedeğini HTTP üzerinden sürdürebilmek.
- **Alternatifler:** LiveKit SFU sunucusu (ilk plan adayıydı; ek işletim maliyeti nedeniyle ertelendi), üyeliksiz davet (`K-007` ile reddedildi).
- **Etkilenen bölümler:** `src/lib/canli-tur/transport.ts`, `audio.ts`, `server/service.ts`, `src/app/sanal-tur/canli/`.
- **Yeniden değerlendirme koşulu:** Kısıtlı kurumsal ağlarda veya 6+ katılımcıda P2P + TURN yetersiz kalırsa SFU (ör. LiveKit) tekrar değerlendirilir.

### ADR-004 — Sürümlü sahne paketi (`selvi-8ee10db5`) ve çift taraflı SHA-256 doğrulaması
- **Tarih:** 2026-12-17 / 2026-12-18 (Ana portal kararı, korundu)
- **Karar:** Canlı Tur sahneyi `/selvi-8ee10db5/` yolundan yükler; `src/lib/canli-tur/selvi-8ee10db5.json` içindeki 69 SHA-256 özetini hem istemci (`assets.ts`, Web Crypto) hem testler hem AI Studio sunucusu doğrular.
- **Gerekçe:** Gelecekte 3B model güncellendiğinde eski görüşmedeki duvar işaretleri ve eşya koordinatlarının yanlış sahneye oturmasını önlemek.
- **Alternatifler:** Sabit `/selvi/` klasörünü doğrulamasız kullanmak (`K-002` ile reddedildi).
- **Etkilenen bölümler:** `src/app/sanal-tur/canli/assets.ts`, `src/lib/canli-tur/document.ts`, `selvi-8ee10db5.json`, `tests/canli-tur/document.test.ts`.
- **Yeniden değerlendirme koşulu:** Yeni sahne sürümü eklendiğinde eski arşivleri yan yana destekleyecek çoklu sürüm yönlendiricisi gerekir.

### ADR-005 — AI Studio için tek-kopya, SHA-256 doğrulamalı çalışma zamanı varlık sunucusu
- **Tarih:** 2026-12-18 (AI Studio'ya özel · Geçici ortam uyarlaması)
- **Karar:** Çalışma dizininde yalnız `rooms.json`, `MODELS.txt` ve `LICENSE-2.0.txt` tutulur; 52 ikili sahne dosyası `src/lib/aistudio-compat/scene-assets.ts` üzerinden sabit commit (`c308961b`) + SHA-256 doğrulamalı `/tmp/selvi-cache-c308961b` önbelleğinden `/selvi/*` ve `/selvi-8ee10db5/*` yollarında sunulur.
- **Gerekçe:** AI Studio çalışma dizini 106 MB (veya 53 MB) ikili dosyada dosya senkronizasyon zaman aşımı veriyor (`H-001`); bu yöntem sıfır kalite kaybı ve tam SHA-256 güvenliğiyle orijinal URL'leri koruyor.
- **Alternatifler:** Model sıkıştırma/basitleştirme (`K-001` ile yasak), yalnızca `.gitignore` (AI Studio eşitlemesini garantilemiyor), ikili kopya tutmak (konteyneri kilitledi).
- **Etkilenen bölümler:** `src/lib/aistudio-compat/scene-assets.ts`, `src/app/selvi/[...file]/route.ts`, `src/app/selvi-8ee10db5/[...file]/route.ts`, `scripts/warm-selvi-cache.mjs`.
- **Yeniden değerlendirme koşulu:** Ana portala (`muhendislik-site`) geri entegrasyonda bu katman taşınmaz; orada statik `public/` klasörleri kullanılır (`MIGRATION.md`).

### ADR-006 — İzole, tembel PGlite yerel veritabanı uyumluluk katmanı
- **Tarih:** 2026-12-18 (AI Studio'ya özel · Geçici ortam uyarlaması)
- **Karar:** `DATABASE_URL` veya `VERCEL` tanımlı değilken ilk SQL sorgusunda bellek içi `@electric-sql/pglite` başlatılır, gerçek `010`/`012`/`013` SQL geçişleri uygulanır ve `@neondatabase/serverless` istekleri (`ep-test.invalid`, `api.invalid`) `globalThis.fetch` + `neonConfig.fetchFunction` üzerinden PGlite'a yönlendirilir.
- **Gerekçe:** Üretim veritabanına dokunmadan (`K-004`) gerçek SQL şemaları, şifreleme, oturum ve Canlı Tur akışlarını AI Studio'da uçtan uca çalıştırmak.
- **Alternatifler:** Sahte bellek içi mock servisler (gerçek SQL/tetikleyici hatalarını gizler), AI Studio Firebase/Cloud SQL'e geçirmek (ana portaldaki PostgreSQL/Neon kodunu bozup geri entegrasyonu zorlaştırır).
- **Etkilenen bölümler:** `src/lib/aistudio-compat/local-pg.ts`, `src/lib/belge-hesap/server/config.ts`, `src/lib/dokumantasyon/runtime-mode.ts`.
- **Yeniden değerlendirme koşulu:** AI Studio'da kalıcı çok oturumlu test gerekirse `.env` içine izole bir test Neon/PostgreSQL `DATABASE_URL` verilerek bu katman otomatik devre dışı bırakılabilir.

### ADR-007 — Ters proxy HTTPS ve iframe oturum çerezi uyumu
- **Tarih:** 2026-12-18 (AI Studio'ya özel · Geçici ortam uyarlaması)
- **Karar:** `src/lib/aistudio-compat/request-context.ts`, `x-forwarded-proto`/`x-forwarded-host` başlıklarıyla HTTPS önizleme iframe'inde `__Host-belge-account` çerezini `SameSite=None; Secure; Partitioned`, düz `http://localhost` ortamında `SameSite=Lax` olarak ayarlar; `validateSameOrigin` yönlendirilmiş kökeni tanır.
- **Gerekçe:** AI Studio önizleme iframe'i farklı üst alan adı altında çalıştığından `SameSite=Lax` çerezleri düşürülüyordu.
- **Alternatifler:** Çerez güvenliğini gevşetmek veya istemci depolamaya belirteç koymak (güvenlik nedeniyle reddedildi).
- **Etkilenen bölümler:** `src/lib/aistudio-compat/request-context.ts`, `src/lib/belge-paylasim/request-validation.ts`, `src/lib/belge-hesap/server/service.ts`, `src/app/api/belgeler/hesap/[action]/route.ts`.
- **Yeniden değerlendirme koşulu:** Geri entegrasyonda ana portalın kendi oturum/köken doğrulama dosyaları korunur.

### ADR-008 — Üç katmanlı Markdown İkinci Beyin hafıza sistemi
- **Tarih:** 2026-12-18 (Kalıcı proje yönetimi kararı)
- **Karar:** Proje hafızası Katman 1 (`AGENTS.md`, `MASTER.md`, `docs/STATUS.md`), Katman 2 (`docs/brain/*.md`) ve Katman 3 (`PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`, `WORK_LOG.md`) olarak salt Markdown dosyalarıyla yönetilir.
- **Gerekçe:** Uzun sohbetlerde, bağlam özetlemelerinde ve model değişimlerinde karar/tercih/hata kaybını önlemek ve token verimliliğini korumak.
- **Alternatifler:** Tek dev doküman (token israfı ve hızlı eskime), uygulama içi UI paneli (`K-008` ile yasak).
- **Etkilenen bölümler:** Depo kökü ve `docs/` dizini.
- **Yeniden değerlendirme koşulu:** Hafıza büyüdükçe `docs/archive/` tarihli arşivlemeye geçilir.

### ADR-009 — Yeni GitHub deposu üzerinden bağımsız ajan devri ve ortam sınırı ayrımı
- **Tarih:** 2026-12-18 (Kalıcı çalışma prensibi — `T-005`)
- **Karar:** AI Studio'da ürün özellikleri, tasarım, model/malzeme ve performans özgürce geliştirilir; ancak tüm ürün kodu depo adı/konteynerden bağımsız taşınabilir tutulur, AI Studio'ya özel çözümler izole edilir ve burada test edilemeyen gerçek ortam doğrulamaları özelliği silmeden `VERIFICATION.md` / `MIGRATION.md` üzerinden devir ajanına aktarılır.
- **Gerekçe:** Proje ileride yeni bir GitHub deposuyla yerel ve ana portal erişimi olan başka bir yapay zekâ ajanına devredilerek `muhendislik-site` içerisine entegre edilecektir.
- **Alternatifler:** AI Studio'da test edilemeyen özellikleri kapatmak/kaldırmak (`K-010` ile reddedildi) veya geçici konteyner önbelleğine kalıcı bağımlılık kurmak (`K-011` ile reddedildi).
- **Etkilenen bölümler:** Tüm geliştirme akışı, `MIGRATION.md`, `VERIFICATION.md`, `src/lib/aistudio-compat/`.
- **Yeniden değerlendirme koşulu:** Ana portalla tek depoya geçildiğinde AI Studio uyumluluk katmanı kaldırılır.

### ADR-010 — AI Studio'da Next 15 korunurken Next 16 uyumu ve platformlar arası `scene-cache.mjs` katmanı
- **Tarih:** 2026-12-18 (Taşınabilirlik sertleştirmesi — `0.1.2-portability-hardening`)
- **Karar:** (1) AI Studio geliştirme ortamında yönetilen `DISABLE_HMR` webpack kancası nedeniyle `next@15` korunur, ancak 42 çekirdek ürün modülünün tamamı ana portalın `next@16.4.6` / `react@19.2.3` sürümüyle uyumlu tutulur. (2) Sabit `/tmp` yerine `os.tmpdir()` + `SELVI_CACHE_DIR` / `SELVI_ASSETS_DIR` / `SELVI_ASSETS_BASE_URL` destekleyen `scene-cache.mjs` ile hem Windows/macOS/Linux taşınabilirliği hem de `public/selvi/` güncellendiğinde eski `/selvi-8ee10db5/*` arşivlerinin korunması sağlanır.
- **Gerekçe:** AI Studio içinde Next 16'ya geçmek yönetilen dev sunucusunu bozma riski taşır; ayrıca Windows PC testlerinde CRLF, standalone SQL eksikliği, sabit `/tmp` ve erken `409` sorunları tespit edildi.
- **Alternatifler:** AI Studio içinde `next@16`'ya zorla yükseltmek (yüksek dev sunucu bozulma riski) veya ikili dosyaları depoya geri koymak (`H-001` eşitleme kilidi).
- **Etkilenen bölümler:** `src/lib/aistudio-compat/scene-cache.mjs`, `scene-assets.ts`, `local-pg.ts`, `next.config.ts`, `.gitattributes`, `MIGRATION.md`.
- **Yeniden değerlendirme koşulu:** AI Studio platform şablonu resmen Next 16'ya geçtiğinde bu depo da Next 16'ya yükseltilebilir.

### ADR-011 — Sahne V2 açılış kataloğu, salt okunur Orijinal mod ve katkısız `selvi_layout_versions` şeması
- **Tarih:** 2026-12-18 (`0.2.0-sahne`)
- **Karar:** (1) `/sanal-tur` açılışı 3B/Three.js, oturum veya mikrofon tetiklemeden hafif Sahne kataloğunu sunar; 3B sahne yalnızca `/sanal-tur/proje/[slug]?mod=...` altında dinamik yüklenir. (2) `original` ve `version` modlarında `editor-bar.tsx` içinde `storage.ts` `connect()` hiç çağrılmaz; böylece oturum açıkken bile `Orijinali gez` kişisel kayda sıfır yazma yapar. (3) Adlandırılmış sürümler ve geri yüklemede otomatik oluşturulan kurtarma kopyaları mevcut `selvi_layouts` tablosunu bozmadan `014_selvi_layout_versions.sql` ile ayrı `selvi_layout_versions` tablosunda AES-256-GCM şifreli tutulur.
- **Gerekçe:** 16 SHA-256 korumalı sahne/editör dosyasını (`storage.ts`, `editor.ts` vb.) ve ana portaldaki mevcut `selvi_layouts` / `canli-tur` sözleşmelerini bozmadan Sahne V2 tasarımını ve çoklu kişisel sürüm akışını eksiksiz kazandırmak.
- **Alternatifler:** `storage.ts` veya `selvi_layouts` şemasını kırıcı biçimde değiştirmek (SHA-256 manifestini ve ana portal geriye uyumunu bozacağı için reddedildi).
- **Etkilenen bölümler:** `src/app/sanal-tur/{page.tsx,sahne/**,proje/[slug]/**,interior.tsx,editor-bar.tsx}`, `src/lib/sanal-tur/*`, `src/app/api/sanal-tur/{route.ts,surumler/**,canli-baslat/**,disa-aktar/**}`, `db/migrations/014_selvi_layout_versions.sql`.
- **Yeniden değerlendirme koşulu:** İkinci gerçek mimari proje eklendiğinde `PROJECTS` listesi (`src/lib/sanal-tur/catalog.ts`) genişletilerek çoklu proje dizini otomatik etkinleşir.

### ADR-012 — Çoklu Sanal Tur Platform Motoru ve Tek Komutluk Portal Devri (`T-007`)
- **Tarih:** 2026-12-25 (Kalıcı mimari ilke)
- **Karar:** Bu depodaki tüm sanal tur araçları (FPS eşya düzenleyici, duvar mesafe/yükseklik kılavuzları, Dolap & Cihaz, Lazer & Ölçüm, Metraj, Paylaşım/QR `/t/[token]`, Canlı Tur, Sahne kataloğu) **turdan/projeden bağımsız ortak motor** olarak geliştirilir; `mustafa-selvi` bu motoru geliştirmek ve doğrulamak için kullanılan referans sahnedir. Yeni veritabanı tabloları ve API'ler `project_slug` ile kapsamlandırılır (`sanal_tur_paylasimlar` örneğinde olduğu gibi); yeni 3B tur eklendiğinde çekirdek sistem kodu kopyalanmadan doğrudan katalog/varlık tanımıyla tüm yetenekleri devralır. Depo kökünde `README.md` + `MIGRATION.md` eksiksiz dosya haritasıyla güncel tutularak başka bir ajanın *"bu GitHub reposunu sanal tur'a entegre et"* talimatıyla doğrudan entegrasyon yapabilmesi garanti altına alınır.
- **Gerekçe:** Kullanıcı paralel olarak birden fazla yeni 3B sanal tur üretecek ve hepsini `smitelagwar/muhendislik-site` (`/sanal-tur`) altında tek çatı sistemde yayınlayacaktır; tek projeye gömülü çözümler her yeni turda kod tekrarı ve bakım maliyeti doğurur.
- **Alternatifler:** Her yeni 3B tur için ayrı kopya UI/düzenleyici yazmak veya yalnız `selvi` sabit adlarına bağlanmak (ölçeklenmediği için reddedildi).
- **Etkilenen bölümler:** `README.md`, `AGENTS.md`, `MIGRATION.md`, `src/lib/sanal-tur/catalog.ts`, tüm yeni `src/lib/sanal-tur/*`, `src/app/sanal-tur/*`, `src/app/t/[token]/*`, `src/app/api/sanal-tur/*` ve `db/migrations/*`.
- **Yeniden değerlendirme koşulu:** İkinci 3B tur paketi geldiğinde `selvi_*` tablo/varlık adaptörleri de çoklu `project_slug` sahne sürücü arayüzü (`TourProjectDriver`) altında birleştirilecektir.


### ADR-012 — Çoklu Sanal Tur Platform Motoru ve Tek Komutluk Portal Devri (`T-007`)
- **Tarih:** 2026-12-25 (Kalıcı mimari ilke)
- **Karar:** Bu depodaki tüm sanal tur araçları (FPS eşya düzenleyici, duvar mesafe/yükseklik kılavuzları, Dolap & Cihaz, Lazer & Ölçüm, Metraj, Paylaşım/QR `/t/[token]`, Canlı Tur, Sahne kataloğu) **turdan/projeden bağımsız ortak motor** olarak geliştirilir; `mustafa-selvi` bu motoru geliştirmek ve doğrulamak için kullanılan referans sahnedir. Yeni veritabanı tabloları ve API'ler `project_slug` ile kapsamlandırılır (`sanal_tur_paylasimlar` örneğinde olduğu gibi); yeni 3B tur eklendiğinde çekirdek sistem kodu kopyalanmadan doğrudan katalog/varlık tanımıyla tüm yetenekleri devralır. Depo kökünde `README.md` + `MIGRATION.md` eksiksiz dosya haritasıyla güncel tutularak başka bir ajanın *"bu GitHub reposunu sanal tur'a entegre et"* talimatıyla doğrudan entegrasyon yapabilmesi garanti altına alınır.
- **Gerekçe:** Kullanıcı paralel olarak birden fazla yeni 3B sanal tur üretecek ve hepsini `smitelagwar/muhendislik-site` (`/sanal-tur`) altında tek çatı sistemde yayınlayacaktır; tek projeye gömülü çözümler her yeni turda kod tekrarı ve bakım maliyeti doğurur.
- **Alternatifler:** Her yeni 3B tur için ayrı kopya UI/düzenleyici yazmak veya yalnız `selvi` sabit adlarına bağlanmak (ölçeklenmediği için reddedildi).
- **Etkilenen bölümler:** `README.md`, `AGENTS.md`, `MIGRATION.md`, `src/lib/sanal-tur/catalog.ts`, tüm yeni `src/lib/sanal-tur/*`, `src/app/sanal-tur/*`, `src/app/t/[token]/*`, `src/app/api/sanal-tur/*` ve `db/migrations/*`.
- **Yeniden değerlendirme koşulu:** İkinci 3B tur paketi geldiğinde `selvi_*` tablo/varlık adaptörleri de çoklu `project_slug` sahne sürücü arayüzü (`TourProjectDriver`) altında birleştirilecektir.

