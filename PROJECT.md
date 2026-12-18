# Mustafa Selvi · 3B Sanal Tur ve Canlı Tur

Bu depo, [smitelagwar/muhendislik-site](https://github.com/smitelagwar/muhendislik-site) mühendislik portalı içerisindeki **3B Sanal Tur**, **3B Eşya Düzenleme Sistemi** ve **Canlı Tur** modüllerinin Google AI Studio ortamında bağımsız geliştirme ve geri entegrasyon amacıyla taşınmış kopyasıdır.

## Amaç

İnşaat mühendisliği ve mimarlık uygulamaları için tarayıcıda gerçek zamanlı çalışan bir 3B görselleştirme, eşya düzenleme, sunum ve usta/müşteri iş birliği platformudur.

- **Proje kapsamı:** Mustafa Selvi 2. normal katı — 6 daire (`D10`–`D15`) + ortak kat holü (`0`), toplam 77 oda başlangıç konumu.
- **Sanal Tur (`/`, `/sanal-tur`):** Three.js 0.172.0 tabanlı gerçek zamanlı 3B gezinti, kat planı, gündüz/akşam ışığı, 28 görselli render galerisi, masaüstü FPS ve mobil dokunmatik kontroller.
- **3B Düzenleme Sistemi:** 1.168 düzenlenebilir eşya grubu, görsel kütüphane, yüzey/zemin hizalama, çakışma denetimi, geri al/yinele, hesaba otomatik sürümlü kayıt (`selvi_layouts`) ve `selvi-layout-v1` JSON dışa aktarımı.
- **Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Hesaplı ve davetli çoklu katılımcı oturumları, ortak kamera, WebRTC sesli görüşme, geçici lazer, Elektrik/Dekorasyon/Şantiye işaretleme ve çizim araçları, öncesi/sonrası karşılaştırması, inceleme izinli arşiv (`canli-tur-v1`) ve JSON içe/dışa aktarımı.

## Teknoloji Yığını

- **Framework:** Next.js App Router, React 19, TypeScript 5
- **3B Motoru:** Three.js `0.172.0`
- **Doğrulama & Güvenlik:** Zod `^4.4.3`, bcryptjs `^3.0.3`, AES-256-GCM şifreleme
- **Veritabanı:** Üretimde PostgreSQL / Neon (`@neondatabase/serverless`); bağımsız AI Studio geliştirme ortamında aynı `010`/`012`/`013` SQL şemalarını çalıştıran izole `@electric-sql/pglite` uyumluluk katmanı.

## Önemli Dizinler ve Dosyalar

| Yol | Görev |
|---|---|
| `src/app/sanal-tur/` | Ana 3B gezinti (`tour.ts`, `interior.tsx`, `surface.ts`, `shadows.ts`), düzenleyici (`editor.ts`, `editor-bar.tsx`, `library.tsx`, `layout-data.ts`, `storage.ts`) ve meta veriler (`pieces.json`, `mounts.json`, `joints.json`, `floor.json`, `mirrors.json`, `contact.json`) |
| `src/app/sanal-tur/canli/` | Canlı Tur stüdyosu (`studio.tsx`, `call.tsx`), yüzey seçimi (`hit-test.ts`), 3B işaret katmanı (`annotation-layer.ts`), lazer (`laser.ts`) ve SHA-256 varlık okuyucu (`assets.ts`) |
| `src/app/sanal-tur/katil/` | Davet bağlantısı karşılama ekranı |
| `src/lib/canli-tur/` | Belge şeması (`document.ts`), doğrulama (`validate.ts`), WebRTC taşıma (`transport.ts`), ses (`audio.ts`), sahne manifesti (`selvi-8ee10db5.json`) ve sunucu servisi (`server/service.ts`) |
| `src/app/api/sanal-tur/` | Kişisel yerleşim (`route.ts`) ve Canlı Tur (`canli/[[...path]]/route.ts`) API uçları |
| `src/components/belge-hesap/` & `src/lib/belge-hesap/` | Hesap sağlayıcı, giriş/kayıt/profil diyaloğu ve sunucu oturum/şifreleme servisleri |
| `src/app/api/belgeler/hesap/[action]/route.ts` | Hesap oturumu, kayıt, giriş, çıkış ve profil API ucu |
| `src/lib/aistudio-compat/` | Yalnızca AI Studio bağımsız ortamına özgü PGlite ve proxy/iframe uyumluluk katmanı |
| `public/selvi/` | Normal tur 3B paketleri (`kat-*.bin`, `map.bin`), dokular (`.webp`), kat planı, oda listesi, 28 galeri görseli ve lisans dosyaları (`MODELS.txt`, `LICENSE-2.0.txt`) |
| `public/selvi-8ee10db5/` | Canlı Tur için SHA-256 bütünlük denetimli sürümlü sahne paketi (53 dosya) |
| `db/migrations/` | `010_belge_hesap.sql`, `012_selvi_layout.sql`, `013_canli_tur.sql` |
| `scripts/` & `tests/canli-tur/` | Sahne bütünlüğü, editör kuralları, belge/ses/WebRTC/veritabanı testleri |

## Doğrulama Komutları

```bash
node --test scripts/check-selvi-tour.mjs
npx tsx --test scripts/check-selvi-editor.ts
npx tsx --test tests/canli-tur/*.test.ts
npm run build
```
