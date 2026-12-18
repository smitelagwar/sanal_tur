# STATUS.md — Anlık Proje Durumu

- **Son güncelleme:** 2026-12-18
- **Mevcut aşama:** **Sahne V2** açılış/katalog deneyimi, adlandırılmış kişisel sürüm yönetimi ve Canlı Tur hazırlık akışı (`0.2.0-sahne`) tamamlandı
- **Kaynak temel:** `smitelagwar/muhendislik-site` (`main`, commit `c308961b9d062b8c9453272ed9ab9508417145cc`) · Sahne sürümü `selvi-8ee10db5`

## Aktif Görev

- Yok — Sahne V2 tasarımı ve tüm gerçek sistem bağlantıları tamamlandı; masaüstü/mobil görsel eşleşme ve kritik akışlar doğrulandı.

## Son Tamamlanan Önemli İşler

1. **Sahne V2 açılış/katalog (`/`, `/sanal-tur`):** Tam ekran oda görseli (`Salon.webp`), büyük `Mustafa Selvi` tipografisi (`Inter Tight Variable` + `Manrope Variable`, çevrimdışı `woff2`), gerçek vektörel mimari kat planı, 28 gerçek renderlı galeri şeridi + tam ekran büyütme ve 3B ön yüklemesiz/girişsiz/mikrofonsuz açılış uygulandı.
2. **Proje / 3B Tur rotası (`/sanal-tur/proje/[slug]`):** Geçersiz slug'larda gerçek “Proje bulunamadı” ekranı, çoklu proje arama/dizin hazır yapısı (üretimde yalnız `Mustafa Selvi`) ve yalnızca `Orijinali gez` / `Düzenime devam et` / sürüm açıldığında `next/dynamic(..., { ssr: false })` ile yüklenen 3B sahne kuruldu. `Orijinali gez` modunda `storage.ts` `connect()` hiç çağrılmaz (`PUT /api/sanal-tur` = 0).
3. **Kişisel Düzenler & Sürüm Yönetimi (`014_selvi_layout_versions.sql`):** Adlandırılmış değişmez sürümler (`Sürüm olarak kaydet`), geri yüklemede otomatik kurtarma kopyası + `409` çakışma koruması (`Bu sürümden devam et`), oda bazlı gerçek “Ne değişti?” fark dökümü, aynı kamera açısında salt okunur **Orijinal / Seçilen düzen** karşılaştırması ve `selvi-layout-v1` JSON indirme eklendi.
4. **Görüşmelerim, Canlı Tur Hazırlık & Ayarlar:** Canlı Tur hazırlık diyaloğu (proje, başlık, başlangıç düzeni [Orijinal / Güncel / Sürüm], daireler, katmanlar, kapsam özeti), gerçek açık/tamamlanan görüşme arşivi, köken doğrulamalı `Davetle katıl`, `canli-tur-v1` / `selvi-layout-v1` ayrımlı `JSON içe aktar` ve 4 bağlı kullanıcı ayarı eklendi. `local-pg.ts` `TIMESTAMPTZ` biçimlendirmesi düzeltilerek tarih gösterimleri gerçek PostgreSQL wire formatıyla hizalandı.

## Çalışan Özellikler

- **Sahne Kataloğu (`/`, `/sanal-tur`):** 3B yüklemeden hızlı açılış, D10–D15 + Kat holü seçimi, gerçek SVG kat planı modalı, 28 renderlı galeri + klavye/dokunmatik gezinme, `Projeler`, `Düzenlerim`, `Görüşmelerim` çekmeceleri ve `Ayarlar`.
- **3B Tur & Eşya Düzenleyici (`/sanal-tur/proje/mustafa-selvi`):** 1.168 hareketli grup, salt okunur `Orijinal` / `Sürüm` görünümleri, aynı kamerada `Orijinal ↔ Düzen` karşılaştırma, `Sürüm olarak kaydet` ve `selvi_layouts` + `selvi_layout_versions` şifreli sunucu kaydı.
- **Hesap ve Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Kayıt/giriş/oturum/profil, SHA-256 bütünlük denetimli `selvi-8ee10db5`, davet üretme/katılma (`/sanal-tur/katil#davet=...`), Canlı Tur hazırlık modalından doğrudan başlatma, katmanlar, işaret/not, WebRTC ve `canli-tur-v1` JSON arşivi.

## Henüz Tamamlanmamış / Açık İşler

- Kullanıcı tarafından yeni geliştirme görevi bekleniyor.
- Uzun vadeli başlıklar [ROADMAP.md](./brain/ROADMAP.md) ve [VERIFICATION.md](./brain/VERIFICATION.md) içinde izlenir.

## Bilinen Sorunlar ve Ortam Sınırları

- **Geçici bellek içi veritabanı (AI Studio):** `DATABASE_URL` tanımlı olmadığında PGlite bellek içi çalışır; sunucu yeniden başladığında test hesapları ve kayıtlar sıfırlanır.
- **Konteynerde paralel `next build` / `compile_applet`:** Canlı `next dev` çalışırken aynı konteynerde `npm run build` veya `compile_applet` çalıştırmak dosya sistemini kilitleyebiliyor (`H-003`, `H-004`).
- **Soğuk `/tmp` önbelleği:** Konteyner yeniden başlarsa çevrimdışı testlerden önce `npm run assets:warm` çalıştırılmalıdır (`H-005`).
- **ESLint React Compiler kuralları:** Pre-existing `studio.tsx` ve `katil/page.tsx` dosyalarında uyarı/hata vardır; yeni/düzenlenen tüm Sahne, API ve uyumluluk dosyalarında 0 hata vardır.

## Son Gerçek Test Sonuçları (2026-12-18)

| Kontrol | Ortam | Sonuç |
|---|---|---|
| `npm run test:unit` (tur + editör + canlı tur + 69/69 SHA-256 + varlık) | AI Studio konteyneri | **34/34 geçti** |
| `tsx --test tests/sanal-tur/sahne.test.ts` (katalog, arama, davet, fark, ayar) | AI Studio konteyneri | **9/9 geçti** |
| `./node_modules/.bin/tsc --noEmit` | AI Studio konteyneri | **0 hata** |
| ESLint (tüm yeni/değişen 22 Sahne + API + uyumluluk dosyası) | AI Studio konteyneri | **0 hata, 0 uyarı** |
| Canlı HTTP API akışları (`oturum`, geçersiz slug, 404 izolasyon, 409 çakışma, kurtarma kopyalı geri yükleme, `canli-baslat`, `disa-aktar`) | AI Studio konteyneri | **Tümü geçti** |
| Playwright görsel + etkileşimli doğrulama (1440×900, 768, 390×844, 320, `Orijinali gez` `PUT=0`, 0 açılış 3B `.bin`, 0 `Invalid Date`) | AI Studio Chromium | **Geçti** |

## Doğrulanmamış Noktalar

- Canlı `next dev` olmayan temiz ortamda `npm run build` + standalone çalıştırma ve ana portala (`muhendislik-site`) birleştirme testi.
- Gerçek PostgreSQL / Neon üzerinde `014_selvi_layout_versions.sql` kalıcılığı ve Vercel dağıtım kabulü.
- Gerçek fiziksel Android/iOS telefonlarda dokunmatik gezinme, 3B FPS ve farklı ağlar/TURN üzerinden canlı WebRTC ses görüşmesi.

## Sıradaki En Mantıklı İşlem

- Kullanıcı geri bildirimine göre Sahne veya 3B tur üzerinde sonraki iyileştirmeye geçmek; ya da temiz ortamda `npm run build` + gerçek Neon doğrulamasını yapmak.
