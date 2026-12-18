# MASTER.md — İkinci Beyin Yönetim Merkezi

Bu belge, projenin üç katmanlı kalıcı hafıza (**İkinci Beyin**) sisteminin haritası ve yönetim kurallarıdır. Diğer belgelerin içeriğini burada tekrar etme; tek ana kaynak ilkesini koru.

## 1. Hafıza Mimarisi ve Dosya Haritası

### Katman 1 — Çekirdek Hafıza (Her yeni oturumda / bağlam kaybında okunur)

| Dosya | Tek Ana Kaynak Görevi |
|---|---|
| [AGENTS.md](./AGENTS.md) | Ajanın kısa çalışma sözleşmesi ve zorunlu başlangıç/bitiş protokolü |
| [MASTER.md](./MASTER.md) | Navigasyon, seçici okuma kuralları, öncelik sırası ve bakım ilkeleri |
| [docs/STATUS.md](./docs/STATUS.md) | Projenin anlık durumu, aktif görev, son test sonuçları ve sıradaki adım |

### Katman 2 — Konuya Özel Hafıza (Yalnızca ilgili görevde seçici okunur)

| Dosya | Tek Ana Kaynak Görevi |
|---|---|
| [docs/brain/PREFERENCES.md](./docs/brain/PREFERENCES.md) | Kullanıcının açık tercihleri ve gözleme dayalı muhtemel eğilimleri |
| [docs/brain/RESTRICTIONS.md](./docs/brain/RESTRICTIONS.md) | İstenmeyen özellikler, reddedilen yaklaşımlar ve yasak kayıtları (`K-xxx`) |
| [docs/brain/INSTRUCTIONS.md](./docs/brain/INSTRUCTIONS.md) | Önemli kullanıcı talimatlarının ve yön değişikliklerinin kronolojik kaydı (`T-xxx`) |
| [docs/brain/MISTAKES.md](./docs/brain/MISTAKES.md) | Geçmiş hatalar, kök nedenler, kalıcı önlemler ve regresyon kontrolleri (`H-xxx`) |
| [docs/brain/DECISIONS.md](./docs/brain/DECISIONS.md) | Mimari ve tasarımsal karar kayıtları (`ADR-xxx`) |
| [docs/brain/ROADMAP.md](./docs/brain/ROADMAP.md) | Tamamlanan aşamalar, kullanıcı onaylı sonraki işler ve uzun vadeli hedefler |
| [docs/brain/IDEAS.md](./docs/brain/IDEAS.md) | Gelecekte değerlendirilebilecek onaylanmamış fikir havuzu |
| [docs/brain/VERIFICATION.md](./docs/brain/VERIFICATION.md) | Gerçek test komutları, etki bazlı kontrol matrisi ve doğrulama sınırları |

### Katman 3 — Yaşayan Teknik Belgeler ve Tarihsel Arşiv (İhtiyaç olduğunda okunur)

| Dosya | Tek Ana Kaynak Görevi |
|---|---|
| [PROJECT.md](./PROJECT.md) | Yaşayan teknik mimari, modüller, 3B sahne, hesap ve Canlı Tur rehberi |
| [CHANGELOG.md](./CHANGELOG.md) | Kullanıcı açısından anlamlı değişikliklerin kronolojik geçmişi |
| [MIGRATION.md](./MIGRATION.md) | Ana portal (`muhendislik-site`) geri entegrasyon ve AI Studio uyarlama kaydı |
| [docs/brain/WORK_LOG.md](./docs/brain/WORK_LOG.md) | Anlamlı görevlerin kısa günlüğü (büyüdüğünde tarihli olarak `docs/archive/` altına taşınır) |

## 2. Seçici Okuma Protokolü

Her görevde yalnızca ilgili dosyaları aç; güncel bağlamda zaten okuduğun dosyayı tekrar okuma:

| Görev Türü | Okunacak Dosyalar |
|---|---|
| Yeni oturum / bağlam özetleme | `AGENTS.md` + `MASTER.md` + `docs/STATUS.md` |
| "Devam et" komutu | `docs/STATUS.md` + aktif görev + `WORK_LOG.md` (son kayıt) |
| Tasarım / arayüz değişikliği | `PREFERENCES.md` + `RESTRICTIONS.md` + ilgili `DECISIONS.md` |
| Hata ayıklama / düzeltme | `MISTAKES.md` + ilgili kaynak kod + `VERIFICATION.md` |
| Yeni özellik geliştirme | `ROADMAP.md` + `RESTRICTIONS.md` + `PROJECT.md` + `PREFERENCES.md` |
| 3B sahne / model / eşya düzenleyici | `PROJECT.md` + `MISTAKES.md` + `DECISIONS.md` + `VERIFICATION.md` |
| Canlı Tur / WebRTC / yetki | `PROJECT.md` + `DECISIONS.md` + `MISTAKES.md` + `VERIFICATION.md` |
| Yeni fikir / öneri istemi | `IDEAS.md` + `ROADMAP.md` + `PREFERENCES.md` + `RESTRICTIONS.md` |
| Ana siteye geri entegrasyon / GitHub | `MIGRATION.md` + `CHANGELOG.md` + `docs/STATUS.md` |

## 3. Kararların Öncelik Sırası ve Çelişki Çözümü

Çelişki doğduğunda şu sırayı uygula:

1. Geçerli güvenlik ve veri koruma sınırları
2. Kullanıcının en güncel açık talimatı
3. Kullanıcının aktif ve kalıcı kararları (`RESTRICTIONS.md`, `INSTRUCTIONS.md`, `DECISIONS.md`)
4. Kullanıcının açık tercihleri (`PREFERENCES.md`)
5. Doğrulanmış teknik gereksinimler ve kaynak kod gerçeği
6. Geçmiş hatalar ve alınmış önlemler (`MISTAKES.md`)
7. Eski planlar, tarihsel notlar ve öneriler (`IDEAS.md`, geçmiş arşivler)

- **Geçici vs. Kalıcı ayrımı:** Geçici ortam kısıtları (ör. AI Studio tek-kopya önbellek veya yerel PGlite) `GEÇİCİ` / AI Studio kapsamlı işaretlenir; kalıcı ürün kararlarıyla karıştırılmaz. Sırf AI Studio'da test edilemiyor diye gerçek ürün özellikleri kaldırılmaz veya basitleştirilmez.
- **Ortam sınırı vs. kod hatası ayrımı:** AI Studio'nun izole yapısından kaynaklanan doğrulanamayan noktalar [VERIFICATION.md](./docs/brain/VERIFICATION.md) "Gerçek Ortamda Doğrulanacaklar" listesinde tutulur; gerçek uygulama hatalarıyla karıştırılmaz.
- **GitHub üzerinden bağımsız devir:** Tüm hafıza ve özellikle [MIGRATION.md](./MIGRATION.md), ileride bu projeyi yeni bir GitHub deposundan okuyacak başka bir ajanın sohbet geçmişini görmeden ana portala (`muhendislik-site`) güvenle entegre edebileceği netlikte tutulur.
- **Eski bilgi çelişkisi:** Yeni kullanıcı talimatı eski kaydı geçersiz kıldığında eski kayıt silinmez; durumu `GEÇERSİZ` veya `GÜNCELLENDİ` olarak işaretlenip yeni kayda bağlanır.
- **Kaynak kod üstünlüğü:** Uygulamanın şu an nasıl çalıştığı konusunda her zaman gerçek kaynak kod ve testler belgelerden üstündür.

## 4. Görev Sonu Güncelleme Tetikleyicileri

Her anlamlı görev tamamlandığında kontrol et ve **yalnızca ilgili** dosyaları güncelle:

- Durum veya sıradaki adım değiştiyse → `docs/STATUS.md` (üzerine yaz, kısa tut)
- Anlamlı bir çalışma tamamlandıysa → `docs/brain/WORK_LOG.md`
- Kullanıcı yeni tercih belirttiyse → `docs/brain/PREFERENCES.md`
- Kullanıcı bir şeyi reddetti/kaldırttıysa → `docs/brain/RESTRICTIONS.md`
- Önemli yeni yön/talimat verildiyse → `docs/brain/INSTRUCTIONS.md`
- Yeni hata/kök neden çözüldüyse → `docs/brain/MISTAKES.md` (ve mümkünse regresyon testi)
- Mimari/tasarım kararı alındıysa → `docs/brain/DECISIONS.md`
- Hedefler veya onaylı işler değiştiyse → `docs/brain/ROADMAP.md`
- Yeni öneri/fikir çıktıysa → `docs/brain/IDEAS.md`
- Yeni doğrulama yöntemi/sınırı oluştuysa → `docs/brain/VERIFICATION.md`
- Mimari, modül veya çalıştırma değiştiyse → `PROJECT.md`
- Kullanıcıya yansıyan değişiklik olduysa → `CHANGELOG.md`
- Ana projeye geri aktarımı etkileyen fark olduysa → `MIGRATION.md`

## 5. Hafıza Bakımı ve Arşivleme Kuralları

- Tek ana kaynak: Aynı bilgiyi birden fazla belgeye kopyalama; gerektiğinde göreli Markdown bağlantısı ver.
- `docs/STATUS.md` her zaman tek ekranlık güncel özet kalır; eski kayıtlar orada biriktirilmez.
- `WORK_LOG.md` yaklaşık 25 kaydı veya ~200 satırı aştığında eski kayıtları `docs/archive/WORK_LOG-YYYY-MM.md` dosyasına taşı ve özet bağlantı bırak.
- Hassas veri (şifre, oturum belirteci, davet token'ı, API anahtarı, gerçek `DATABASE_URL`) hiçbir hafıza dosyasına yazılmaz.
- Her bakım geçişinde kırık dahili bağlantıları ve çelişkili durum etiketlerini temizle.
