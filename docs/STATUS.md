# STATUS.md — Anlık Proje Durumu

- **Son güncelleme:** 2026-12-18
- **Mevcut aşama:** Temel taşıma + İkinci Beyin + taşınabilirlik sertleştirmesi (`0.1.2-portability-hardening`) tamamlandı · Yeni geliştirme aşamasına hazır
- **Kaynak temel:** `smitelagwar/muhendislik-site` (`main`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) · Sahne sürümü `selvi-8ee10db5` · Bağımsız PC testi yapılan GitHub deposu: `smitelagwar/sanal_tur` (`d580f4f`)

## Aktif Görev

- Yok — Bağımsız gerçek bilgisayar denetimindeki 9 madde giderildi ve İkinci Beyin güncellendi; Hüseyin'in önceliklendireceği ilk yeni özellik görevi bekleniyor.

## Son Tamamlanan Önemli İşler

1. Ana portaldan 3B Sanal Tur, 3B Eşya Düzenleme, Hesap ve Canlı Tur modülleri (52/52 kaynak dosya) eksiksiz taşındı; bağımsız Windows PC denetiminde (`d580f4f`) `npm run build` ve 2 bağımsız Chrome sürecinde gerçek WebRTC + ses + yeniden bağlanma + arşiv + JSON doğrulandı.
2. Standalone build 503 hatası (`outputFileTracingIncludes` + çoklu kök `resolveMigrationPath`), Windows Git CRLF SHA-256 bozulması (`.gitattributes`), eksik test bağımlılıkları (`playwright`, `esbuild`) ve `tsconfig.json` `rtc.ts` dışlaması giderildi.
3. Platformlar arası doğrulamalı varlık katmanı (`src/lib/aistudio-compat/scene-cache.mjs`) eklendi: `os.tmpdir()`, `SELVI_CACHE_DIR`, çevrimdışı `SELVI_ASSETS_DIR`, `SELVI_ASSETS_BASE_URL`, `warm-selvi-cache.mjs --out / --verify-only`, `browser.mjs` çözücü uyumu ve `/selvi-8ee10db5/*` eski görüşme koruması (erken `409` düzeltildi + 3 regresyon testi eklendi).
4. Kullanılmayan şablon dosyaları (`use-mobile.ts`, `utils.ts`), `tsconfig.tsbuildinfo` ve gereksiz bağımlılıklar temizlendi; `test:unit`, `assets:warm`, `assets:verify` betikleri eklendi.

## Çalışan Özellikler

- **Normal 3B Tur (`/`, `/sanal-tur`):** 6 daire (`D10`–`D15`) + ortak kat holü (`0`), 77 başlangıç konumu, kat planı, gündüz/akşam ışığı, 28 görselli galeri, masaüstü FPS/fare ve mobil dokunmatik kontroller.
- **3B Eşya Düzenleme:** 1.168 hareketli grup, görsel kütüphane, yüzey/duvar/zemin hizalama, 90° döndürme, kopyalama/silme, geri al/yinele, hesaba sürümlü kayıt (`selvi_layouts`) ve `selvi-layout-v1` JSON dışa aktarım.
- **Hesap ve Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Kayıt/giriş/oturum/profil, SHA-256 bütünlük denetimli `selvi-8ee10db5` sahne yükleme, davet üretme/katılma, Elektrik/Dekorasyon/Şantiye katmanları, işaret/not/yer kaydı, WebRTC erişim/sinyal alışverişi, oturum kapatma, inceleme izinleri ve `canli-tur-v1` JSON içe/dışa aktarım.

## Henüz Tamamlanmamış / Açık İşler

- Kullanıcı tarafından yeni özellik geliştirme görevleri henüz belirlenmedi.
- Uzun vadeli mimari/saha başlıkları (çoklu `sceneVersion` kayıt haritası, gerçek telefon/TURN testi vb.) [ROADMAP.md](./brain/ROADMAP.md) ve [VERIFICATION.md](./brain/VERIFICATION.md) içinde izlenir.

## Bilinen Sorunlar ve Ortam Sınırları

- **Geçici bellek içi veritabanı (AI Studio):** `DATABASE_URL` tanımlı olmadığında PGlite bellek içi çalışır; sunucu yeniden başladığında test hesapları ve kayıtlar sıfırlanır.
- **Konteynerde paralel `next build` / `compile_applet`:** Canlı `next dev` çalışırken aynı konteynerde `npm run build` veya `compile_applet` çalıştırmak dosya sistemini kilitleyebiliyor (`H-003`, `H-004`).
- **Konteynerde Playwright tarayıcı ikilisi:** `playwright@1.66` için eşleşen Chromium ikilisi konteynerde kurulu değil; eski `chrome-headless-shell-1247` ile zorlamak konteyneri kilitler (`H-011`). `tests/canli-tur/browser.mjs` yerel PC'de `npx playwright install chromium` sonrası çalıştırılmalıdır.
- **Soğuk `/tmp` önbelleği:** Konteyner yeniden başlarsa çevrimdışı testlerden önce `npm run assets:warm` çalıştırılmalıdır (`H-005`); canlı HTTP istekleri eksik dosyayı otomatik indirip doğrular.
- **ESLint 16 React Compiler kuralları:** `npm run lint` orijinal taşınan dosyalarda (`studio.tsx`, `katil/page.tsx`) uyarı/hata bildirir; uyumluluk katmanı ve yeni test dosyalarında 0 hata vardır.

## Son Gerçek Test Sonuçları (2026-12-18)

| Kontrol | Ortam | Sonuç |
|---|---|---|
| `npm run test:unit` (tur 6 + editör 13 + canlı tur 18 + varlık/arşiv 3) | AI Studio konteyneri | **40/40 geçti** (69/69 SHA-256 dahil) |
| `./node_modules/.bin/tsc --noEmit` (`rtc.ts` + yeni testler dâhil) | AI Studio konteyneri | **0 hata** |
| ESLint (`aistudio-compat`, `selvi*/`, `tests/aistudio-compat`) | AI Studio konteyneri | **0 hata, 0 uyarı** |
| `npm run assets:warm` / `--verify-only` | AI Studio konteyneri | **53/53 SHA-256 doğrulandı** |
| Canlı HTTP kontrolü (`/`, `/sanal-tur`, `/sanal-tur/canli`, `kat-10.bin`, `1.webp`, `oturum`) | AI Studio konteyneri | **Tümü HTTP 200**, `available: true` |
| `npm run build` + 2 bağımsız Chrome WebRTC/ses/yeniden bağlanma/arşiv/JSON | Gerçek Windows PC (`d580f4f`) | **Geçti** |

## Doğrulanmamış Noktalar

- Yeni `0.1.2-portability-hardening` değişikliklerinin gerçek Windows PC üzerinde tekrar `npm run build` + `node .next/standalone/server.js` + `node --test tests/canli-tur/browser.mjs` ile doğrulanması.
- Farklı ağlar / kısıtlı kurumsal NAT üzerinde gerçek fiziksel telefonlarla (Android/iOS) mikrofonlu WebRTC ses ve TURN aktarımı.
- Gerçek PostgreSQL / Neon kalıcılığı ve Vercel dağıtım kabulü.

## Sıradaki En Mantıklı İşlem

- Yeni geliştirme görevine geçmek (veya güncel commit GitHub'a aktarıldığında PC'de standalone + `browser.mjs` doğrulamasını yapmak).
