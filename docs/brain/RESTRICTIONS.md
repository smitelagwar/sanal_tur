# RESTRICTIONS.md — İstenmeyenler ve Reddedilen Yaklaşımlar

Bu dosya, Hüseyin'in açıkça istemediği veya proje genelinde reddedilen yaklaşımları kaydeder. Yeni bir karar eski bir kaydı geçersiz kılarsa satır silinmez; durumu `GEÇERSİZ` veya `GÜNCELLENDİ` yapılıp yeni kayda bağlanır.

**Durumlar:** `AKTİF` · `GEÇİCİ` · `GÜNCELLENDİ` · `GEÇERSİZ`

---

### K-001 — 3B model kalitesini düşürmek veya basitleştirmek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Dosya boyutu veya performans gerekçesiyle mevcut 3B geometrileri, dokuları veya çözünürlükleri düşürmek ya da modelleri değiştirmek.
- **Sebep:** Mimari ve mühendislik sunum kalitesi projenin temel değeridir.
- **Kapsam:** `public/selvi/*`, `public/selvi-8ee10db5/*` ve ilgili 3B yükleme hattı.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Aynı ikili dosyaları iki kez saklamak yerine SHA-256 doğrulamalı tek-kopya önbellek/sunum kullanmak (`ADR-005`).

### K-002 — SHA-256 bütünlük doğrulamasını ve sahne sürümlendirmesini kaldırmak
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Manifest (`selvi-8ee10db5.json`) doğrulamasını devre dışı bırakmak veya eski görüşme arşivlerinin farklı sahne sürümüyle sessizce açılmasına izin vermek.
- **Sebep:** Model değiştiğinde eski görüşmedeki duvar/eşya işaretlerinin yanlış yere kaymasını önlemek.
- **Kapsam:** `src/app/sanal-tur/canli/assets.ts`, `src/lib/canli-tur/`, `/selvi-8ee10db5/*`.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Orijinal sürümlü URL yollarını ve istemci + sunucu SHA-256 doğrulamasını korumak; uyuşmazlıkta `409` dönmek.

### K-003 — Test kapsamını daraltmak veya hataları gizlemek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Testleri geçirmek için doğrulamaları gevşetmek, kontrolleri atlamak veya çalışmayan bir şeyi çalışıyor göstermek.
- **Sebep:** Güvenilirlik ve kalıcı çözüm beklentisi.
- **Kapsam:** Tüm proje (`scripts/`, `tests/`, tarayıcı ve derleme doğrulamaları).
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Kök nedeni çözmek; ortam nedeniyle doğrulanamayan sınırları dürüstçe raporlamak.

### K-004 — Üretim veritabanına veya kullanıcının GitHub depolarına müdahale etmek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Ana sitenin canlı Neon/PostgreSQL veritabanında değişiklik yapmak veya `smitelagwar/*` depolarına push etmek.
- **Sebep:** AI Studio bağımsız geliştirme ortamıdır; ana siteye aktarım kontrollü olarak `MIGRATION.md` üzerinden yapılır.
- **Kapsam:** Tüm veritabanı, dağıtım ve Git işlemleri.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** AI Studio'da izole yerel PGlite kullanmak ve geri entegrasyonu `MIGRATION.md` ile belgelemek.

### K-005 — İstenmeden yeni özellik, tasarım değişikliği veya yapay zekâ sohbet kutusu eklemek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Kullanıcı talep etmeden mevcut arayüzü yeniden tasarlamak, istenmeyen özellik eklemek veya uygulamaya sohbet/AI paneli koymak.
- **Sebep:** Öncelik mevcut uygulamanın sadakatle korunması ve kontrollü geliştirilmesidir.
- **Kapsam:** Tüm kullanıcı arayüzü ve özellik kapsamı.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Fikirleri `docs/brain/IDEAS.md` içine kaydetmek, yalnızca onaylanan işleri uygulamak.

### K-006 — Canlı Tur'da video/ses kaydı alıp zaman çizelgesinde tekrar oynatmak
- **Tarih:** 2026-12-17 (Kaynak: `Canlı Tur - Kararlar ve Fikirler`)
- **İstenmeyen davranış:** Görüşmenin video, ses ve kamera hareketlerini kaydedip video oynatıcı gibi tekrar oynatma mimarisi kurmak.
- **Sebep:** Kullanıcı ertesi gün dünkü evin içinde bağımsız gezebilmeyi ve işaretlere/notlara bakmayı seçti.
- **Kapsam:** Canlı Tur arşiv ve belge modeli (`canli-tur-v1`).
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** `before`/`after` durumları, kalıcı işaretler, notlar, kayıtlı bakış açıları (`places`) ve gezilebilir arşiv.

### K-007 — Canlı Tur'da üyeliksiz (hesapsız) davet katılımı
- **Tarih:** 2026-12-17 (Kaynak: `Canlı Tur - Kararlar ve Fikirler`)
- **İstenmeyen davranış:** Canlı görüşmeye veya kapalı arşive hesap olmadan anonim giriş vermek.
- **Sebep:** Katılımcı kimliği, tek kullanıcılı davet sahiplenmesi ve erişim iptali mevcut Belgeler hesap sistemi üzerinden yönetilir.
- **Kapsam:** `/sanal-tur/canli`, `/sanal-tur/katil`, `/api/sanal-tur/canli/*`. (Normal tur `/sanal-tur` hesapsız kalır.)
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Mevcut hesap sistemiyle giriş/kayıt sonrası davet bağlama.

### K-008 — İkinci Beyin hafıza dosyalarını uygulama arayüzünde göstermek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** `AGENTS.md`, `MASTER.md`, `docs/*` hafıza belgeleri için uygulamada kullanıcıya açık UI ekranı veya panel eklemek.
- **Sebep:** Bunlar yalnızca geliştirme ve proje yönetimi belgeleridir.
- **Kapsam:** Tüm uygulama arayüzü.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Hafızayı depo içinde salt Markdown dosyaları olarak yönetmek.

### K-009 — AI Studio konteynerinde `next dev` açıkken `npm run build` veya `compile_applet` çalıştırmak
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Bu konteynerde çalışan `next dev` ile eşzamanlı `npm run build` ya da `compile_applet` çağırarak konteyneri kilitlemek.
- **Sebep:** `compile_applet` platform hatası üretiyor; paralel `next build` ise `.next` / işçi çakışmasıyla konteyneri kilitliyor (`H-003`, `H-004`).
- **Kapsam:** Yalnızca AI Studio geliştirme konteyneri.
- **Durum:** `GEÇİCİ`
- **Kabul edilen yaklaşım:** `npx tsc --noEmit`, birim/entegrasyon testleri ve canlı HTTP/Playwright doğrulaması kullanmak; tam `next build` kontrolünü ayrı/temiz ortamda çalıştırmak.

### K-010 — AI Studio ortam sınırları yüzünden gerçek sistem özelliklerini kaldırmak veya basitleştirmek
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** AI Studio'da birebir test edilemiyor (gerçek ağ WebRTC, fiziksel cihaz mikrofonu, üretim DB, TURN vb.) gerekçesiyle ana sistemde gereken bir özelliği silmek, devre dışı bırakmak veya yüzeyselleştirmek.
- **Sebep:** Uygulama ileride yeni GitHub deposu üzerinden ana mühendislik sitesine tam kapsamıyla entegre edilecek ve orada gerçek ortamda doğrulanacaktır (`T-005`).
- **Kapsam:** Tüm ürün özellikleri ve altyapı geliştirmeleri.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Mevcut kaynak kod, teknik bilgi ve yerel/otomatik testlerle en doğru mühendislik uygulamasını geliştirip gerçek ortam kontrollerini `VERIFICATION.md` ve `MIGRATION.md` içine kaydetmek.

### K-011 — Geliştirmeyi yalnızca mevcut konteynerin geçici dosya veya önbelleğine bağımlı bırakmak
- **Tarih:** 2026-12-18
- **İstenmeyen davranış:** Yeni model, doku, veri veya kodun yalnızca bu konteynerin `/tmp` dizininde ya da tek seferlik yerel durumda yaşaması ve GitHub'a aktarıldığında eksik kalması.
- **Sebep:** Başka bir ortamda ve başka bir yapay zekâ ajanı tarafından yeni GitHub deposundan eksiksiz devralınabilmesi gerekir (`T-005`).
- **Kapsam:** Tüm yeni varlıklar, yapılandırmalar ve bağımlılıklar.
- **Durum:** `AKTİF`
- **Kabul edilen yaklaşım:** Her yeni varlığın, bağımlılığın ve kaynağın depo içinde taşınabilir veya doğrulanmış/tekrarlanabilir kaynağa bağlı olması ve `MIGRATION.md` içinde belgelenmesi.
