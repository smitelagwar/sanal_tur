# ROADMAP.md — Hedefler ve Gelişim Yol Haritası

Bu dosyada **kullanıcının onayladığı işler** ile **bekleyen teknik başlıklar / uzun vadeli hedefler** kesin biçimde ayrılır. Onaylanmamış öneriler buraya değil [IDEAS.md](./IDEAS.md) dosyasına yazılır.

## 1. Tamamlanan Aşamalar

- **Aşama 0 — Ana Portal Temeli (Kaynak depo `c308961b` / `a99c10d8`):** Mustafa Selvi 2. kat 3B Sanal Tur (77 oda başlangıcı, 6 daire + hol), 3B Eşya Düzenleme (1.168 grup, görsel kütüphane, sürümlü hesap kaydı) ve Canlı Tur (ortak kamera, WebRTC ses, 3 katman, lazer, arşiv, JSON içe/dışa aktarım).
- **Aşama 1 — AI Studio'ya Birebir Taşıma ve Doğrulama (2026-12-18):** 52/52 kaynak dosyanın taşınması, SHA-256 doğrulamalı tek-kopya varlık sunucusu, tembel PGlite + iframe çerez uyumluluğu ve gerçek tarayıcı doğrulaması.
- **Aşama 2 — Kalıcı İkinci Beyin Hafıza Altyapısı (2026-12-18):** 3 katmanlı Markdown proje hafızasının (`AGENTS.md`, `MASTER.md`, `docs/*`, `PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`) kurulması.
- **Aşama 3 — Ortak 3B Sanal Tur Platform Yetenekleri (2026-12-18 – 2026-12-25):** Sahne V2 katalog + adlandırılmış kişisel sürümler (`014`), kirişleri açık güncel model (`a99c10d8`), 36 ultra gerçekçi koltuk, 5 araçlı sade Lazer & Ölçüm + 360° Kot Lazeri, Otomatik Metraj Özeti, görsel 23 modellerli Parametrik Dolap & Cihaz, oyun benzeri FPS/FPV çalışma alanı (duvarda canlı kenar mesafesi & yerden yükseklik kılavuzları, canlı tavan/zemin sınır senkronu, tam mobil dokunmatik deneyim) ve `muhendislik-site` uyumlu kısa misafir paylaşımı (`/t/[token]`, `/t/[token]/gorsel`, `015`, QR sunum kartı, canlı görüntülenme sayacı ve anlık iptal).

## 2. Devam Eden İşler

- Aktif kod görevi yok — `T-007` çoklu sanal tur platform vizyonu, kök `README.md` ve güncel `MIGRATION.md` devir haritası tamamlandı; kullanıcının seçeceği sonraki ileri seviye sistem geliştirmesi bekleniyor.

## 3. Kullanıcı Tarafından Onaylanan Sonraki İşler

- *(Kullanıcı paralel olarak yeni 3B sanal turlar üretirken, bu depoda tüm sanal turlara ortak uygulanacak sistem özelliklerini ileri seviyeye taşımaya devam edeceğiz; sıradaki somut özellik kullanıcı yönlendirmesiyle netleşecek.)*

## 4. Bekleyen Açık Teknik Doğrulama Başlıkları (Önceki Rehberlerden Devralınan)

> Not: Aşağıdakiler `Sanal Tur - Ana Rehber` kaydında açık olarak belirtilmiş teknik doğrulama/sertleştirme maddeleridir; kullanıcı öncelik vermeden uygulamaya başlanmaz.

- **Gerçek ağ ve fiziksel cihazda ses/TURN testi:** Farklı internet sağlayıcıları, kısıtlı NAT, Android/iOS telefonlar, arka plana geçiş ve gerçek mikrofonla WebRTC ses ölçümü; gerekirse `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL` yapılandırması.
- **Yeni sahne sürümü ile eski arşiv yan yana testi:** Yeni bir sahne paketi üretildiğinde eski `selvi-8ee10db5` arşivlerinin bozulmadan açılması ve eksik dosyada JSON kurtarma akışı.
- **Uzun süreli çoklu cihaz ölçümü:** Üç gerçek cihazda uzun oturum, yönetici ayrılıp dönüşü, bellek/pil/gecikme ve Vercel/Neon kota maliyet ölçümü.
- **Temiz ortamda üretim derlemesi:** AI Studio'daki paralel `next dev` kısıtı dışında tek başına `npm run build` + ana portal geri entegrasyon kabulü.

## 5. Bağımlılıklar

- **Kalıcı çok kullanıcılı test:** Gerçek (izole test) PostgreSQL/Neon `DATABASE_URL` + şifreleme anahtarları.
- **Kısıtlı ağ sesli görüşme:** Süreli ve kota sınırlı TURN aktarım sunucusu bilgileri.
- **Ana portala geri aktarım:** [README.md](../../README.md) ve [MIGRATION.md](../../MIGRATION.md) kontrol listesi + ana depodaki `prepare-belge-account.mjs` / `010`–`015` geçişleri.

## 6. Uzun Vadeli Hedefler

- Bu depoyu, `smitelagwar/muhendislik-site` (**İnşa Blog** · `/sanal-tur`) üzerinde yayınlanacak **tüm 3B sanal turlarda ortak çalışan, ileri seviye mühendislik ve müşteri sunum platform motoru** haline getirmek (`T-007` / `ADR-012`).
- Yeni üretilen her 3B sanal turu (yeni katlar, daireler, villalar, ticari projeler) ek kod tekrarı olmadan doğrudan bu ortak sisteme (eşya taşıma, dolap/cihaz, lazer/ölçüm, metraj, paylaşım/QR, Canlı Tur) bağlayabilecek temiz çoklu-tur mimarisine olgunlaştırmak.
- Bu GitHub deposu başka bir yapay zekâ ajanına *"bu GitHub reposunu sanal tur'a entegre et"* şeklinde verildiğinde, tek seferde ve sıfır karmaşayla `muhendislik-site` içine entegre edilebilirliği sürekli korumak.
