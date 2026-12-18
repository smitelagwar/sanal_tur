# STATUS.md — Anlık Proje Durumu

- **Son güncelleme:** 2026-12-18
- **Mevcut aşama:** Temel taşıma tamamlandı · İkinci Beyin hafıza altyapısı kuruldu · Yeni geliştirme aşamasına hazır
- **Kaynak temel:** `smitelagwar/muhendislik-site` (`main`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) · Sahne sürümü `selvi-8ee10db5`

## Aktif Görev

- Yok — İkinci Beyin kurulumu tamamlandı; kullanıcının seçeceği ilk yeni geliştirme görevi bekleniyor.

## Son Tamamlanan Önemli İşler

1. Ana portaldan 3B Sanal Tur, 3B Eşya Düzenleme, Hesap ve Canlı Tur modülleri (52/52 kaynak dosya) eksiksiz taşındı.
2. AI Studio dosya senkronizasyon sınırı, 52 ikili varlık için sabit commit + SHA-256 doğrulamalı tek-kopya önbellek sunucusuyla (`/tmp/selvi-cache-c308961b`) kalite düşürmeden çözüldü.
3. `DATABASE_URL` yokken gerçek `010`/`012`/`013` SQL şemalarını çalıştıran tembel PGlite + ters proxy/iframe çerez uyumluluk katmanı (`src/lib/aistudio-compat/`) eklendi ve yeniden başlatma hatası (`globalThis.fetch` + `src/instrumentation.ts` temizliği) giderildi.
4. Gerçek tarayıcıda normal tur, 7 birim (Kat Holü + D10–D15), akşam ışığı, mobil kumanda, 28 görselli galeri, 3B eşya düzenleyici + kütüphane + otomatik kayıt ve 2 kullanıcılı Canlı Tur akışları doğrulandı.

## Çalışan Özellikler

- **Normal 3B Tur (`/`, `/sanal-tur`):** 6 daire (`D10`–`D15`) + ortak kat holü (`0`), 77 başlangıç konumu, kat planı, gündüz/akşam ışığı, 28 görselli galeri, masaüstü FPS/fare ve mobil dokunmatik kontroller.
- **3B Eşya Düzenleme:** 1.168 hareketli grup, görsel kütüphane, yüzey/duvar/zemin hizalama, 90° döndürme, kopyalama/silme, geri al/yinele, hesaba sürümlü kayıt (`selvi_layouts`) ve `selvi-layout-v1` JSON dışa aktarım.
- **Hesap ve Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Kayıt/giriş/oturum/profil, SHA-256 bütünlük denetimli `selvi-8ee10db5` sahne yükleme, davet üretme/katılma, Elektrik/Dekorasyon/Şantiye katmanları, işaret/not/yer kaydı, WebRTC erişim/sinyal alışverişi, oturum kapatma, inceleme izinleri ve `canli-tur-v1` JSON içe/dışa aktarım.

## Henüz Tamamlanmamış / Açık İşler

- Kullanıcı tarafından yeni özellik geliştirme görevleri henüz belirlenmedi (mevcut aşama yalnızca eksiksiz taşıma + hafıza kurulumu).
- Uzun vadeli saha/doğrulama başlıkları [ROADMAP.md](./brain/ROADMAP.md) içinde izlenir.

## Bilinen Sorunlar ve Ortam Sınırları

- **Geçici bellek içi veritabanı (AI Studio):** `DATABASE_URL` tanımlı olmadığında PGlite bellek içi çalışır; sunucu yeniden başladığında test hesapları ve kayıtlar sıfırlanır.
- **Konteynerde paralel `next build`:** Canlı `next dev` çalışırken aynı konteynerde `npm run build` veya `compile_applet` çalıştırmak konteyner dosya sistemini kilitleyebiliyor (ayrıntı: [MISTAKES.md](./brain/MISTAKES.md) `H-003`, `H-004`).
- **Soğuk `/tmp` önbelleği:** Konteyner yeniden başlarsa çevrimdışı testlerden önce `node scripts/warm-selvi-cache.mjs` çalıştırılmalıdır (`H-005`); canlı HTTP istekleri eksik dosyayı otomatik indirip doğrular.
- **ESLint 16 React Compiler kuralları:** `npm run lint` orijinal taşınan dosyalarda (`studio.tsx`, `katil/page.tsx`) 22 uyarı/hata bildirir; AI Studio uyumluluk dosyalarında 0 hata vardır.

## Son Gerçek Test Sonuçları (2026-12-18)

| Kontrol | Sonuç |
|---|---|
| `node --test scripts/check-selvi-tour.mjs` | **6/6 geçti** |
| `npx tsx --test scripts/check-selvi-editor.ts` | **13/13 geçti** |
| `npx tsx --test tests/canli-tur/{audio,document,furniture,transport,db}.test.ts` | **18/18 geçti** (69/69 SHA-256 dahil) |
| `npx tsc --noEmit` | **0 hata** |
| HTTP varlık taraması (`/selvi/*`, `/selvi-8ee10db5/*`) | **55/55 ve 53/53 HTTP 200** (manifest dışı 404) |
| Canlı 2 kullanıcılı Canlı Tur API + HTTPS iframe çerez | **Tüm adımlar HTTP 200/201** |
| Gerçek Chromium görsel ve işlevsel kontrol | **0 konsol hatası**, canlı siteyle görsel eşleşme |

## Doğrulanmamış Noktalar

- Farklı ağlar / kısıtlı kurumsal NAT üzerinde gerçek fiziksel telefonlarla (Android/iOS) gerçek mikrofonlu WebRTC ses ve TURN aktarımı.
- Yeni sahne sürümü üretildiğinde eski arşivin yan yana açılması deneyi.
- AI Studio dışındaki temiz bir ortamda (tek başına) tam `next build` + Vercel/Neon dağıtım kabulü.

## Sıradaki En Mantıklı İşlem

- İkinci Beyin kurulumu onaylandıktan sonra Hüseyin'in önceliklendireceği ilk gerçek geliştirme veya iyileştirme görevini [ROADMAP.md](./brain/ROADMAP.md) üzerine işleyip başlatmak.
