# ROADMAP.md — Hedefler ve Gelişim Yol Haritası

Bu dosyada **kullanıcının onayladığı işler** ile **bekleyen teknik başlıklar / uzun vadeli hedefler** kesin biçimde ayrılır. Onaylanmamış öneriler buraya değil [IDEAS.md](./IDEAS.md) dosyasına yazılır.

## 1. Tamamlanan Aşamalar

- **Aşama 0 — Ana Portal Temeli (Kaynak depo `c308961b`):** Mustafa Selvi 2. kat 3B Sanal Tur (77 oda başlangıcı, 6 daire + hol), 3B Eşya Düzenleme (1.168 grup, görsel kütüphane, sürümlü hesap kaydı) ve Canlı Tur (ortak kamera, WebRTC ses, 3 katman, lazer, arşiv, JSON içe/dışa aktarım).
- **Aşama 1 — AI Studio'ya Birebir Taşıma ve Doğrulama (2026-12-18):** 52/52 kaynak dosyanın taşınması, SHA-256 doğrulamalı tek-kopya varlık sunucusu, tembel PGlite + iframe çerez uyumluluğu, 37/37 test + 69/69 SHA-256 doğrulaması ve gerçek tarayıcıda 7 birim / editör / galeri / 2 kullanıcılı Canlı Tur denetimi.
- **Aşama 2 — Kalıcı İkinci Beyin Hafıza Altyapısı (2026-12-18):** 3 katmanlı Markdown proje hafızasının (`AGENTS.md`, `MASTER.md`, `docs/*`, `PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`) kurulması.

## 2. Devam Eden İşler

- Şu an aktif kod geliştirme görevi yok — İkinci Beyin kurulumu tamamlandı, kullanıcının seçeceği sonraki geliştirme bekleniyor.

## 3. Kullanıcı Tarafından Onaylanan Sonraki İşler

- *(Henüz kullanıcı tarafından seçilip onaylanmış yeni özellik veya değişiklik yok. Kullanıcı yeni görev verdiğinde buraya eklenecek.)*

## 4. Bekleyen Açık Teknik Doğrulama Başlıkları (Önceki Rehberlerden Devralınan)

> Not: Aşağıdakiler `Sanal Tur - Ana Rehber` kaydında açık olarak belirtilmiş teknik doğrulama/sertleştirme maddeleridir; kullanıcı öncelik vermeden uygulamaya başlanmaz.

- **Gerçek ağ ve fiziksel cihazda ses/TURN testi:** Farklı internet sağlayıcıları, kısıtlı NAT, Android/iOS telefonlar, arka plana geçiş ve gerçek mikrofonla WebRTC ses ölçümü; gerekirse `TURN_URL`/`TURN_USERNAME`/`TURN_CREDENTIAL` yapılandırması.
- **Yeni sahne sürümü ile eski arşiv yan yana testi:** Yeni bir sahne paketi üretildiğinde eski `selvi-8ee10db5` arşivlerinin bozulmadan açılması ve eksik dosyada JSON kurtarma akışı.
- **Uzun süreli çoklu cihaz ölçümü:** Üç gerçek cihazda uzun oturum, yönetici ayrılıp dönüşü, bellek/pil/gecikme ve Vercel/Neon kota maliyet ölçümü.
- **Temiz ortamda üretim derlemesi:** AI Studio'daki paralel `next dev` kısıtı dışında tek başına `npm run build` + ana portal geri entegrasyon kabulü.

## 5. Bağımlılıklar

- **Kalıcı çok kullanıcılı test:** Gerçek (izole test) PostgreSQL/Neon `DATABASE_URL` + şifreleme anahtarları.
- **Kısıtlı ağ sesli görüşme:** Süreli ve kota sınırlı TURN aktarım sunucusu bilgileri.
- **Ana portala geri aktarım:** [MIGRATION.md](../../MIGRATION.md) kontrol listesi ve ana depodaki `prepare-belge-account.mjs` / `010`–`013` geçişleri.

## 6. Uzun Vadeli Hedefler

- Mustafa Selvi 3B Sanal Tur ve Canlı Tur altyapısını ofis, müşteri ve saha ustaları için yüksek güvenilirlikli, yeni özelliklerle zenginleşmiş bir mühendislik iş birliği platformuna dönüştürmek.
- Bu depoda geliştirilip doğrulanan yenilikleri sorunsuz ve temiz biçimde ana mühendislik portalına (`smitelagwar/muhendislik-site`) geri entegre etmek.
- Mimari/teknik yapıyı ileride başka katlara ve farklı inşaat projelerine taşınabilir olgunlukta tutmak.
