# STATUS.md — Anlık Proje Durumu

- **Son güncelleme:** 2026-12-24
- **Mevcut aşama:** **Varsayılan House Flipper FPS/FPV Çalışma Alanı (Duvarda Canlı Kenar Mesafesi & Yerden Yükseklik Kılavuzları, İlk Tıkta Kesintisiz `?mod=orijinal → Düzenim` Geçişi, Sıcak Işıklı Üzerine Gelme Vurgusu + Doğrudan `Q/R` Yerinde Döndürme, `E/C/Del/0/B/Tab` Kısayolları + Tekleşik `1–5` Alt Çubuk + Ayrı Mobil Dokunmatik Çubuk)** + Otomatik Metraj Özeti + Özel Ölçülü Dolap & Cihaz Deneme + Sade 3B Lazer/İşaretleme + Ultra Gerçekçi 36 Koltuk + Sahne V2 + Alçıpansız/Kirişleri Açık Normal Tur (`a99c10d8`)
- **Kaynak temel:** `smitelagwar/muhendislik-site` (`a99c10d854cc` normal tur / `c308961b` Canlı Tur arşivi `selvi-8ee10db5`)

## Aktif Görev

- Yok — Tüm sabit olmayan tavan armatürleri (2,85 m LED `Spot`, `Avize`, `LED panel`, `Perde`, `Antre sarkıtı`), duvarlar arası eşya taşıma (`Musluk`, `Priz`, `Anahtar`, `Tablo`, `Havluluk`, `Lavabo aynası` vb.) ve zemine bırakılan duvar eşyalarının WC dahil dar alanlarda sorunsuz geri seçilmesi tamamlandı. Tüm birim testleri (`63/63` + `7/7 + 35/35`, 69/69 SHA-256) ve masaüstü (`1440×900`) + mobil (`390×844`) canlı Chromium doğrulamaları 0 konsol hatasıyla geçti.

## Son Tamamlanan Önemli İşler

1. **Tavan Armatürleri Canlı Geometri Senkronu, Duvarlar Arası Güvenli Taşıma ve Zemine Bırakılan Eşya Geri Seçimi (`live-piece-bounds.ts`, `fps-builder.ts`, `fps-builder-engine.ts`, `editor-bar.tsx`, `fps-workspace.ts`):**
   - Korumalı 16 dosyaya dokunmadan `LivePieceBoundsCache` eklendi: yüklenen `kat-*.bin` geometrisinden her parçanın gerçek canlı 3B koordinatları (ör. kirişli tavanda `2,85 m` LED `Spot`lar, `Antre sarkıtı` ve masalar) okunarak ışın seçimi, sıcak tavan/zemin vurgu halkaları ve `editor.ts` çerçevesi gerçek 3B mesh ile milimetrik eşlendi; tavan taşımada 1:1 tavan takibi (`5,5 m` erişim), canlı tavan duvar boşluk lazerleri ve `Avize`/`Perde`/`LED panel`/`Antre sarkıtı` için yerinde `Q/R` döndürme eklendi.
   - Duvar eşyalarını taşırken `Q/R` veya tekerleğin gizlice duvar yapışmasını kapatıp eşyayı yere düşürmesi engellendi (`shouldBlockCarryWallRotate`); duvardayken eşya bakılan duvara otomatik döner, zemine indirme açıkça `T` / `Zemine al` ile yapılır ve yerleştirmeden sonra el anında temizlenir (`editor.clear()`).
   - `pickPieceByRayObb` içinde WC niş kutuları gibi parçayı/kamerayı içine alan geniş duvar kutularının parçayı gizlemesi giderildi; zemine bırakılan `Musluk` gibi küçük duvar eşyaları altın zemin köşe kılavuzlarıyla anında seçilip tekrar duvara takılabiliyor. Ayrıca dar odalarda (WC) yakın mesafe cm etiketlerinin ekranı kaplamaması için kameradan gerçek etiket mesafesine göre perspektif ölçekleme uygulandı ve mobildeki çift `Zemine` düğmesi tekilleştirildi.
2. **Görsel Dolap & Cihaz Kataloğu, Canlı 3B Hayalet Yerleştirme ve Tekleşik Oyun Kontrolleri (`cabinet-preview.ts`, `cabinet-thumb.tsx`, `cabinet-interaction.ts`, `cabinet-bridge.ts`, `cabinet-engine.ts`, `cabinet-tools.tsx`, `cabinet-tools.module.css`, `fps-builder-engine.ts`, `editor-bar.tsx`, `fps-workspace.ts`, `interior.tsx`):**
   - Tüm 23 Türk standardı dolap/buzdolabı/beyaz eşya modeli için `computeCabinetPlan` geometrisinden canlı 3/4 izometrik SVG ürün önizlemesi (`CabinetThumb`) üretildi; katalog kartları, hayalet yerleştirme çubuğu, seçili inceleme başlığı ve liste çekmecesinde renk/kapak değişimine anlık tepki veriyor.
   - Model seçildiğinde zorunlu FPS kilidine sokmak yerine görünür oda duvarında canlı yarı saydam 3B hayalet önizleme (`updateGhost`), köşeye gömülmeyi önleyen akıllı duvar hizalama (`computeSmartWallClamp`) ve ince `İptal · 90° · Yerleştir` çubuğu eklendi; mobilde `Dolap` açıkken alt `mobile-touch-dock` gizlenerek çift çubuk çakışması kaldırıldı ve mobil kaydırıcı taşmaları giderildi.
   - `CabinetBridge` ve birleşik `HoverHit` (`piece | cabinet`) ışın hedefleyicisiyle yerleştirilen tüm dolap/cihazlar `Dolap` paneli kapalıyken bile diğer eşyalar gibi parlar ve doğrudan `E` (Taşı), `Q/R` (90° Döndür), `C` (Kopyala), `O` (Ölçü/Renk), `Del`/`3 Sil` + `Ctrl+Z`/`Geri al` ve mobilde dokun-incele alt paneliyle yönetilir.
2. **Duvarda Taşıma ve İnceleme Sırasında Canlı Kenar Uzaklığı ve Yerden Yükseklik Ölçümü (`fps-builder.ts`, `fps-builder-engine.ts`, `editor-bar.tsx`, `fps-builder.module.css`):**
   - `computeWallMountMetrics` ve `formatWallMountSummary` eklendi: duvara monte tüm öğeler için bakan kişinin perspektifine göre yakın duvar kenarına mesafe (`Sol` / `Sağ`, kolon/dik duvar/köşe/kapı-pencere boşluğu dahil, menzil içindeyse karşı kenar da görünür ve ±2 cm içinde ortalandığında vurgulanır) ve yerden yükseklik (`Yerden ... cm`, 20 cm altı kompakt priz/anahtarlarda ek `(aks ... cm)`) hesaplanır.
   - `fps-builder-engine.ts` içine duvar düzleminde dikey yerleşim çerçevesi, uç çizgili yatay kenar lazer(ler)i (nane-camgöbeği), dikey yerden yükseklik lazeri + eşyanın hemen altında asılı yüksek kontrastlı sıcak altın `↑ ... cm` etiketi, tek kare gecikmeyi sıfırlayan `preSyncMesh.onBeforeRender` senkronizasyonu ve duvar çakışmasında (`invalid = true`) kırmızı çerçeve ile canlı cm değerlerini hareket eden öğede kilitleyen `outline` takibi eklendi.
   - Masaüstü (`fps-target-readout`, `fps-wall-metrics`, `fps-context-metrics`) ve mobil (`mobile-inspect-wall-metrics`, `mobile-wall-metrics`) HUD satırları eklendi; mobilde taşmasız ayrı satır yerleşimi ve çakışma uyarısı yanında canlı cm görünürlüğü sağlandı.
2. **Masaüstü FPS/FPV İlk Tık & Asenkron İşlem Güvenilirlik Düzeltmesi (`editor-bar.tsx`, `library.tsx`, `fps-builder-engine.ts`, `fps-builder.ts`, `fps-workspace.ts`, `interior.tsx`):**
   - Ana sayfadan varsayılan `?mod=orijinal` ile girildiğinde ilk `Sol Tık`, `E`, `Q/R`, `C`, `Del`, `0` veya katalogdan eşya ekleme işleminin `mode: "original" → "personal"` geçişindeki `editor.enable(false)` + `editor.load()` yüzünden anında silinmesi (`H-015`), eylemleri yükleme bitimine kuyruklayan `runEditableAction` / `flushPendingAction` ve senkron `liveViewRef` yapısıyla kökünden giderildi (`?mod=orijinal` salt okunur `PUT=0` kuralı korundu).
   - Başka daireden gelen asenkron `editor.add()` (katalog seçimi, `C` kopyala, `2 Kopyala`) yüklenirken editörün erken kapanıp eklemeyi iptal etmesi `addingCountRef` + `startAdd` + `shouldEnableDirectDragEditor(..., pendingAction)` korumasıyla çözüldü.
   - `canPieceRotateInPlace` yalnızca `floor`/`rug`/`surface` öğeleri için `true` dönecek şekilde düzeltildi; duvar öğeleri (`Anahtar`, `Priz`, `Tablo`, `Kombi`) artık yerinde dönmeyen `[Q/R] Döndür` ipucunu yanlış göstermiyor.
   - `Tab` tuşunun arama kutusu odaklıyken de kataloğu kapatması (`allowTabCloseCatalog`), `?mod=orijinal` içinden `B` tuşuyla doğrudan `Düzenim`e geçilmesi, `Del`/`Ctrl+Z` sonrası `invalidateHover()` ile ışığın anında güncellenmesi ve `tour.ts` bastırılırken `releaseCaptureSafe` çağrısı eklendi.
2. **Mobil Dokunmatik Deneyim Yenilemesi (`fps-workspace.ts`, `fps-builder-engine.ts`, `editor-bar.tsx`, `fps-builder.module.css`, `library.tsx`, `interior.tsx`, `tour.module.css`):**
   - `.moveZone` dokunma hırsızlığı (`pointer-events: auto` → `none`) ve boşta dolaşırken yanlışlıkla eşya sürükleme sorunu giderildi; ekranda parmak kaydırmak daima kamerayı çevirir, kısa dokunuş (`≤ 12 px`, `≤ 450 ms`) sol yarı dahil her eşyayı sıcak şampanya-altın Fresnel ışığıyla aydınlatıp başparmak hizasında tekil alt paneli açar (`mobile-touch-dock` ile asla üst üste binmez).
   - **İnceleme paneli** (`Taşı`, yerinde çakışma kontrollü `90°`, `Kopyala`, `Sil`, gerekirse `İlk konuma al`) ve **Taşıma paneli** (`İptal`, `Yakın` `−35 cm`, `Uzak` `+35 cm`, `90°`, `Yerleştir` + varsa `Zemine al / Tekli-Takım / Kombi karşıya`) eklendi; taşıma sırasında üst-sağ araç çubuğu gizlenerek üstten yerleşim önizlemesiyle çakışma önlendi.
   - Katalog mobilde gerçek alt çekmeceye (`border-radius: 20px 20px 0 0` + tutamaç), sanal klavyeyi açmayan arama kutusuna ve tek satır yatay kaydırılabilir kategori sekmelerine geçirildi; yürüme çubuğu (`.pad`) alt paneller açıkken otomatik yukarı kalkar (`+38/+58 px` boşluk), katalog/kat planı/metraj açılınca gizlenir; mobil üst çubuğa kompakt `Önce/Sonra` karşılaştırma düğmesi eklendi.
2. **Varsayılan House Flipper FPS/FPV Çalışma Alanı ve Işıklı Eşya Etkileşimi (`fps-workspace.ts`, `fps-builder.ts`, `fps-builder-engine.ts`, `fps-builder.module.css`, `editor-bar.tsx`, `interior.tsx`, `laser-tools.tsx`, `cabinet-tools.tsx`):**
   - Masaüstünde sayfa açıldığında doğrudan FPS/FPV çalışma alanı hazırdır (`1 Taşı · 2 Kopyala · 3 Sil · 4 Ölçüm · 5 Dolap | Tab Katalog · J Metraj`, `M` plan, `H` yardım, `L` 360° kot lazeri, `[`/`]` kot yüksekliği); ayrı bir düzenleme ekranına girmeden (`?mod=orijinal` dahil) herhangi bir eşyanın üzerine gelindiğinde eşya **yumuşak sıcak şampanya-altın Fresnel kenar ışığı** (`ShaderMaterial`) + **radyal zemin ışık havuzu** + ince köşe kılavuzlarıyla aydınlanır ve canlı boyut, en yakın duvar mesafesi (`Duvara 100 cm`) ile bağlamsal tuş ipuçları gösterilir.
   - Üzerine gelinen eşyada ele almadan doğrudan **`Q`/`R`** ile yerinde ±90° döndürme (çakışma kontrolü + sığmazsa uyarı bildirimi, başarıda onay + `Geri al`), **`E`** ile taşıma/bırakma, **`C`** ile kopyalama, **`Del`/`Backspace`** ile silme, **`0`/`Home`** ile ilk mimari konumuna alma, **`F`** ile FPS imleç kilidi ve **`B`** ile hem misafir hem girişli kullanıcılar için anlık **Önce/Sonra (`Orijinal ↔ Düzenim`)** karşılaştırması çalışır.
2. **Duvardaki Öğeleri Doğrudan Tıklayıp Düzenleme, Taşıma, Boyutlandırma, Silme ve Gerçek Geri Alma (`laser-math.ts`, `laser-engine.ts`, `laser-tools.tsx`, `laser-tools.module.css`):**
   - 3B sahnede mevcut herhangi bir duvar notu, işaret, ok/çizim veya ölçünün üzerine doğrudan tıklandığında kopya oluşturmadan öğeyi seçen isabet sistemi (`pickItem` + `pickItemAlongRay`, duvar arkası görünürlük korumalı) eklendi.
   - Yalnızca bir öğe seçildiğinde açılan sade düzenleme çubuğu eklendi: satır içi metin düzenleme (işareti nota veya notu işarete dönüştürme dahil), 5 renk seçeneği, duvar yazısı boyutu (`K / O / B`), başka duvara/konuma taşıma (`Taşı` — çizimleri yeni duvar açısına göre düzlemsel döndürür), `Tamamla / Yapıldı` işareti ve tek tıkla `Sil` (`Delete`/`Backspace` destekli).
   - `Geri al` (`Ctrl+Z`) gerçek 30 adımlı geçmiş yığınına geçirildi: silme, taşıma, düzenleme, renklendirme ve toplu temizleme işlemleri tek tıkla geri alınabiliyor.
3. **Derin Hata Taraması ve 3B/UI/Mobil Düzeltme Turu (2026-12-22):**
   - **Dolap & Cihaz 3B doğruluk ve çakışma (`cabinet-engine.ts`, `cabinet-parametric.ts`, `cabinet-tools.module.css`):** Hareket ettirilmemiş gömülü oda mobilyaları (`layout-data.ts` + canlı `userData.piece`) ile gerçek 3B OBB çakışma tespiti eklendi (ör. `"Kanepe ile çakışıyor — başka duvara alın"`); ahşap (Meşe/Ceviz) ve fırçalı inox dokulara dünya-metre UV ölçekleme eklendi (`createTexturedBoxGeo`); Three.js `map: undefined` konsol uyarıları sıfırlandı; 3B üst/tavan etiketlerinin üst çubukla çakışması giderildi; dar sürgülü vestiyer, boy fırın dolabı özeti ve tam kaplama dış kapak kenarları düzeltildi; mobilde (`390×844`) 2 sütunlu kaydırıcıların sağdan taşması ve alt çekmece yüksekliği düzeltildi.
   - **Lazer & Ölçüm (`laser-tools.tsx`, `laser-engine.ts`):** `Lazer & Ölçüm` kapatıldığında 360° yeşil lazer ışınının sahnede açık kalması giderildi; çift `"Kapat"` düğmesi `"Kapalı"` olarak ayrıldı; 3B duvar notu çizgisi kaldırılıp `polygonOffset` ve daha dengeli harf boyuyla inceltildi.
   - **Düzenleyici, Mobil Joystick ve İframe-Güvenli Onaylar (`editor-bar.tsx`, `tour.module.css`, `canli/studio.tsx`, `account-dialog.tsx`, `account-profile-form.tsx`):** Misafir oturumunda `"Kendi düzenimle düzenle"` penceresi iptal edildiğinde `Orijinal görünüm` korunması sağlandı; mobil yürüme çubuğu (`.pad`) Lazer/Dolap açıkken üst-sola taşınarak alt çekmeceyle çakışması önlendi; korumalı `storage.ts` dışındaki tüm `window.confirm`/`window.prompt` çağrıları satır içi onaylara ve giriş alanlarına dönüştürüldü.
4. **İlk Kapsamlı Hata Taraması, Otomatik Metraj Özeti, Dolap & Cihaz, 5 Araçlı Lazer/İşaretleme, 36 Koltuk ve Sahne V2.**

## Çalışan Özellikler

- **Sahne Kataloğu (`/`, `/sanal-tur`):** 3B yüklemeden hızlı açılış, D10–D15 + Kat holü seçimi, gerçek SVG kat planı modalı, 28 renderlı galeri, `Projeler`, `Düzenlerim`, `Görüşmelerim` ve `Ayarlar`.
- **3B Tur, Varsayılan FPS Çalışma Alanı, Metraj, Dolap & Cihaz ve Lazer & Ölçüm (`/sanal-tur/proje/mustafa-selvi`):** 1.168 hareketli grup, 36 ultra gerçekçi koltuk, kirişleri açık güncel model (`a99c10d8`), sıcak ışıklı üzerine gelme vurgusu + doğrudan `Q/R`/`E`/`C`/`Del`/`0`/`B` eşya kısayolları, **Otomatik Metraj Özeti** (tüm daireler + tek oda, kopyala + Excel CSV), **Dolap & Cihaz** deneme aracı (mobilya çakışma kontrolü + dünya-metre UV dokular + canlı cm boşluk), **5 araçlı sade Lazer & Ölçüm** çubuğu, salt okunur `Orijinal` / `Sürüm` görünümleri ve şifreli sunucu kaydı.
- **Hesap ve Canlı Tur (`/sanal-tur/canli`, `/sanal-tur/katil`):** Kayıt/giriş/oturum/profil, SHA-256 bütünlük denetimli `selvi-8ee10db5`, davet üretme/katılma, katmanlar, kutusuz duvar/tavan/zemin çizim & duvar yazısı & ölçüm, 360° Kot Lazeri canlı yayın, lazerden tek tıkla kalıcı sabitleme, WebRTC ve `canli-tur-v1` JSON arşivi.

## Henüz Tamamlanmamış / Açık İşler

- Kullanıcı tercihine göre sonraki mühendislik/saha araçları (ör. fotoğraflı saha hata raporu / PDF çıktısı, birim fiyatlı maliyet tahmini veya canlı tur iyileştirmeleri).
- Uzun vadeli başlıklar [ROADMAP.md](./brain/ROADMAP.md) ve [VERIFICATION.md](./brain/VERIFICATION.md) içinde izlenir.

## Bilinen Sorunlar ve Ortam Sınırları

- **Geçici bellek içi veritabanı (AI Studio):** `DATABASE_URL` tanımlı olmadığında PGlite bellek içi çalışır; sunucu yeniden başladığında test hesapları ve kayıtlar sıfırlanır.
- **Konteynerde paralel `next build` / `compile_applet`:** Canlı `next dev` çalışırken aynı konteynerde `npm run build` veya `compile_applet` çalıştırmak dosya sistemini kilitleyebiliyor (`H-003`, `H-004`).
- **Soğuk `/tmp` önbelleği:** Konteyner yeniden başlarsa çevrimdışı testlerden önce `npm run assets:warm` çalıştırılmalıdır (`H-005`).
- **ESLint React Compiler kuralları:** Tüm depo (`src/` ve `tests/`) **0 hata, 0 uyarı** durumundadır.

## Son Gerçek Test Sonuçları (2026-12-24)

| Kontrol | Ortam | Sonuç |
|---|---|---|
| `npm run test:unit` (tur + kiriş/clip-in + editör + canlı tur + 69/69 SHA-256 + varlık) | AI Studio konteyneri | **7/7 + 35/35 geçti** |
| `npx --yes tsx --test tests/sanal-tur/*.test.ts` (Canlı Geometri Sınırları & Tavan/WC + Duvar Kenar/Yükseklik + FPS Workspace + Mobil Dokunmatik + Işıklı Vurgu + Metraj + Dolap + Lazer + Koltuk + Sahne) | AI Studio konteyneri | **63/63 geçti (0 hata)** |
| `./node_modules/.bin/tsc --noEmit` | AI Studio konteyneri | **0 hata** |
| `./node_modules/.bin/eslint src/ tests/` (tüm depo) | AI Studio konteyneri | **0 hata** |
| Chromium 3B doğrulaması (`1440×900` masaüstü + `390×844` mobil, `?mod=orijinal&oda=10`, 2 tur) | AI Studio konteyneri | **0 konsol hatası; D10 Salon'da 2,85 m tavan LED `Spot` canlı vurgu + tavan taşıma (`152 cm` / `264 cm` lazer) + sil/geri al, D10 WC'de `Musluk` komşu duvara taşıma + `R` duvar koruma bildirimi + kompakt `↑ 135 cm` etiketi + `T` ile WC zeminine bırakıp yerden altın halkayla anında geri seçme & duvara takma hem masaüstünde hem mobilde görsel doğrulandı** |

## Doğrulanmamış Noktalar

- İki farklı gerçek cihaz/ağ arasında Canlı Tur WebRTC oturumunda 360° Kot Lazeri canlı yayını (`level` paketi) ve karşı tarafta lazerden sabitleme senkronizasyonu (birim testleriyle doğrulandı; canlı 2 cihaz testi açık).
- Canlı `next dev` olmayan temiz ortamda `npm run build` + standalone çalıştırma ve ana portala (`muhendislik-site`) birleştirme testi.
- Gerçek PostgreSQL / Neon üzerinde `014_selvi_layout_versions.sql` kalıcılığı ve Vercel dağıtım kabulü.
- Gerçek fiziksel Android/iOS telefonlarda dokunmatik gezinme, 3B FPS ve farklı ağlar/TURN üzerinden canlı WebRTC ses görüşmesi.

## Sıradaki En Mantıklı İşlem

- Kullanıcı geri bildirimine göre Metraj Özeti üzerinde genişletme (ör. isteğe bağlı m² birim fiyat / toplam bütçe hesabı veya PDF çıktı) ya da sonraki saha aracına geçmek.
