# STATUS.md — Anlık Proje Durumu

- **Son güncelleme:** 2026-12-20
- **Mevcut aşama:** **3B Lazer Metre + 360° Kot Lazeri + Çok Yüzeyli Çizim/İşaretleme + Lazerden Tek Tıkla Sabitleme Tamamlandı** + Ultra Gerçekçi 36 Koltuk + Sahne V2 + Alçıpansız/Kirişleri Açık Normal Tur (`a99c10d8`)
- **Kaynak temel:** `smitelagwar/muhendislik-site` (`a99c10d854cc` normal tur / `c308961b` Canlı Tur arşivi `selvi-8ee10db5`)

## Aktif Görev

- Yok — Tekil 3B Tur ve Canlı Tur için 360° Kot Lazeri, 3B lazer mesafe ölçer, yerden yükseklik (kot) ölçümü, duvar/tavan/zemin/eşya hata notları + çizim araçları ve lazerden tek tıkla kalıcı işaret sabitleme tamamlandı; kullanıcıdan yeni özellik veya ince ayar talebi bekleniyor.

## Son Tamamlanan Önemli İşler

1. **3B Lazer Metre, 360° Kot Lazeri, Çok Yüzeyli Çizim/Not ve Tek Tıkla Sabitleme (Tekil 3B Tur + Canlı Tur):**
   - **360° Kot Lazeri (`Yatay 360°`, `Dikey 360°`, `Çapraz 360°`):** Gerçek oda duvar/kolon/kiriş/perde/mobilya geometrisine ışın izleyen (tek çizim çağrılı toplu hacimsel lazer ışını), tıklayarak veya kaydırıcı/`±5 cm`/hazır şantiye kotlarıyla (`+30`, `+110`, `+150`, `+210`, `+245 cm`) ayarlanan yeşil/kırmızı 360° lazer düzlemi ve duvar kot etiketleri (`360° +110,0 cm`); Canlı Turda sunucudan katılımcılara canlı senkronize (`level` paketi).
   - **3B Lazer Mesafe Ölçer (`Mesafe Ölç`) & Yerden Yükseklik (`Yükseklik / Kot`):** Aynı duvar veya herhangi iki 3B nokta arası canlı önizlemeli toplam/yatay/Δkot ölçümü (`Ö-01`) ve her yüzey/eşyadan döşemeye dikey şakül çizgili `+XXX,X cm` kot pini (`KOT-01`).
   - **Duvar / Tavan / Zemin / Eşya İşaretleme, Hata Notu & Çizim:** Kategorize saha/hata notları (`Hatalı`, `Eksik`, `Tamir`, `Kontrol`, `Priz / Hat`, `Not`) ve yüzey çizimleri (`Çizgi`, `Ok`, `Kutu`, `Daire`, `Kalem`), 1.168 eşya grubu otomatik tanıma, açılır `Kayıtlar` listesi (odaya git, yerinde düzenle, `Açık`/`Tamamlandı`, sil, JSON dışa aktar, `localStorage` kalıcılığı).
   - **Canlı Lazer Gösterici + Tek Tıkla `"Lazerden sabitle"`:** Hem tekil turda hem Canlı Turda anlık lazer noktasını (yüzey + `Kot +XX,X cm`) tek tıkla numaralı kalıcı işarete dönüştürme; `validate.ts` ve `stroke.ts` içine tavan/zemin doğrulama ve çizim desteği eklendi, 16 korumalı Canlı Tur dosyası dokunulmadan korundu.
2. **Ultra Gerçekçi Koltuk Yükseltmesi (36/36 Koltuk, `D10`–`D15`):** Salon ve Oturma odası kanepeleri parametrik geometri, 3B biye, çakışmasız kırlentler, şal ve PBR bukle/kadife/kaşmir shader ile yenilendi.
3. **Alçıpansız/Kirişleri Açık Normal Tur Eşitlemesi (`a99c10d8`) & Sahne V2 (`/`, `/sanal-tur`):** Çift izole önbellek, 22 ıslak hacim clip-in tavanı, 3B ön yüklemesiz Sahne açılışı, kat planı, 28 renderlı galeri ve `014_selvi_layout_versions.sql` sürüm yönetimi.

## Çalışan Özellikler

- **Sahne Kataloğu (`/`, `/sanal-tur`):** 3B yüklemeden hızlı açılış, D10–D15 + Kat holü seçimi, gerçek SVG kat planı modalı, 28 renderlı galeri, `Projeler`, `Düzenlerim`, `Görüşmelerim` ve `Ayarlar`.
- **3B Tur, Lazer & Ölçüm ve Eşya Düzenleyici (`/sanal-tur/proje/mustafa-selvi`):** 1.168 hareketli grup, 36 ultra gerçekçi koltuk, kirişleri açık güncel model (`a99c10d8`), **Lazer & Ölçüm** araç çubuğu (360° Kot Lazeri, 3B Mesafe, Kot, Hata Notu, Çizim, Lazerden Sabitle, Kayıtlar çekmecesi), salt okunur `Orijinal` / `Sürüm` görünümleri ve şifreli sunucu kaydı.
- **Hesap ve Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Kayıt/giriş/oturum/profil, SHA-256 bütünlük denetimli `selvi-8ee10db5`, davet üretme/katılma, katmanlar, duvar/tavan/zemin çizim & ölçüm, 360° Kot Lazeri canlı yayın, lazerden tek tıkla kalıcı sabitleme, WebRTC ve `canli-tur-v1` JSON arşivi.

## Henüz Tamamlanmamış / Açık İşler

- Kullanıcı tercihine göre diğer canlı tur / mühendislik özellikleri (fotoğraflı saha raporu, keşif/metraj özeti, çoklu eşya iyileştirmeleri vb.).
- Uzun vadeli başlıklar [ROADMAP.md](./brain/ROADMAP.md) ve [VERIFICATION.md](./brain/VERIFICATION.md) içinde izlenir.

## Bilinen Sorunlar ve Ortam Sınırları

- **Geçici bellek içi veritabanı (AI Studio):** `DATABASE_URL` tanımlı olmadığında PGlite bellek içi çalışır; sunucu yeniden başladığında test hesapları ve kayıtlar sıfırlanır.
- **Konteynerde paralel `next build` / `compile_applet`:** Canlı `next dev` çalışırken aynı konteynerde `npm run build` veya `compile_applet` çalıştırmak dosya sistemini kilitleyebiliyor (`H-003`, `H-004`).
- **Soğuk `/tmp` önbelleği:** Konteyner yeniden başlarsa çevrimdışı testlerden önce `npm run assets:warm` çalıştırılmalıdır (`H-005`).
- **ESLint React Compiler kuralları:** Pre-existing `studio.tsx` ve `katil/page.tsx` dosyalarında uyarı/hata vardır; yeni/düzenlenen tüm Lazer, Sahne, koltuk, API ve uyumluluk dosyalarında 0 hata vardır.

## Son Gerçek Test Sonuçları (2026-12-20)

| Kontrol | Ortam | Sonuç |
|---|---|---|
| `npm run test:unit` (tur + kiriş/clip-in + editör + canlı tur + 69/69 SHA-256 + varlık) | AI Studio konteyneri | **7/7 + 35/35 geçti** |
| `tsx --test tests/sanal-tur/{laser-tools,sofa-geometry,sahne}.test.ts` | AI Studio konteyneri | **19/19 geçti** |
| `./node_modules/.bin/tsc --noEmit` | AI Studio konteyneri | **0 hata** |
| ESLint (tüm 12 yeni/değişen lazer, motor, taşıma ve doğrulama dosyası) | AI Studio konteyneri | **0 hata, 0 uyarı** |
| Chromium 3B doğrulaması (masaüstü 1440×900 + mobil 390×844 + `/sanal-tur/canli`) | AI Studio konteyneri | **0 konsol hatası; 360° yatay/çapraz lazer, mesafe, kot, tavan notu, duvar çizimi, lazerden sabitleme ve sayfa yenileme kalıcılığı doğrulandı** |

## Doğrulanmamış Noktalar

- İki farklı gerçek cihaz/ağ arasında Canlı Tur WebRTC oturumunda 360° Kot Lazeri canlı yayını (`level` paketi) ve karşı tarafta lazerden sabitleme senkronizasyonu (birim testleriyle doğrulandı; canlı 2 cihaz testi açık).
- Canlı `next dev` olmayan temiz ortamda `npm run build` + standalone çalıştırma ve ana portala (`muhendislik-site`) birleştirme testi.
- Gerçek PostgreSQL / Neon üzerinde `014_selvi_layout_versions.sql` kalıcılığı ve Vercel dağıtım kabulü.
- Gerçek fiziksel Android/iOS telefonlarda dokunmatik gezinme, 3B FPS ve farklı ağlar/TURN üzerinden canlı WebRTC ses görüşmesi.

## Sıradaki En Mantıklı İşlem

- Kullanıcı geri bildirimine göre Lazer & Ölçüm/Canlı Tur üzerinde sonraki özelliği (ör. PDF/görselli saha hata raporu veya canlı tur senaryoları) geliştirmek; ya da temiz ortamda `npm run build` + gerçek 2 cihazlı WebRTC doğrulamasını yapmak.
