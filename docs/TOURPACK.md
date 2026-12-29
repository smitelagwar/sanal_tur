# TourPack v1 — Evrensel Çoklu Sanal Tur Standardı

`tour-pack-v1`, Mustafa Selvi 3B Sanal Tur platformunun **sıfır TypeScript kodu düzenleyerek** sınırsız sayıda yeni proje, kat, daire, villa, ofis veya yapay zekâ / Blender destekli 3B sahne ekleyebilmesi için tasarlanmış açık paket standardıdır.

---

## 1. Nasıl Çalışır? (Drop-In Keşif)

Sunucu her istekte iki kaynağı birleştirir (`src/lib/sanal-tur/tour-pack-server.ts`):

1. **Dahili referans paketler:** `src/lib/sanal-tur/packs/mustafa-selvi.pack.ts` (`driver: "selvi-kat-bin-v1"`).
2. **Tak-çalıştır (drop-in) klasörler:** `public/tours/<slug>/pack.json` (`driver: "glb-scene-v1"`, `"gaussian-splat-v1"`, `"pano-360-v1"` veya `"selvi-kat-bin-v1"`).

Yeni bir projeyi `public/tours/<slug>/` klasörüne koyduğunuz anda:
- `/sanal-tur` ana kataloğunda ve **Projeler** çekmecesinde otomatik görünür.
- `/sanal-tur/proje/<slug>` sayfası sürücüye (`driver`) göre uygun 3B yürüyüş motorunu başlatır.
- `/api/sanal-tur/paketler` ve `/api/sanal-tur/paketler/<slug>` uç noktalarından doğrulanmış paket özeti/tanımı sunulur.
- Kişisel düzen kayıtları, adlandırılmış sürümler (`tour_versions`) ve QR/sosyal medya paylaşım bağlantıları (`/t/<token>`) o proje kimliğiyle izole biçimde çalışır.

---

## 2. Desteklenen 3B Sürücüler (`driver`)

| Sürücü | Kullanım Alanı | Özellikler |
| :--- | :--- | :--- |
| `selvi-kat-bin-v1` | Mustafa Selvi yüksek hassasiyetli ikili kat sahnesi (`kat.bin`) | 1.168 eşya grubu, tam duvar/zemin çarpışma ve yapışma editörü, dolap/lazer araçları, **`360° Gez` (`G` / `?gorunum=pano`) + Mimari Render Görünümü (`V`)**, **Stüdyo 3B Maket (`O` / `?gorunum=maket`, Açık Stüdyo + oda odak)**, **Kesintisiz El Kamerası & Oda Oda Otomatik Tur (`P` / `?sunum=1`)**, WebRTC Canlı Tur |
| `glb-scene-v1` | Blender, Revit/SketchUp → GLB veya yapay zekâ ile üretilmiş evrensel `.glb` / `.gltf` sahneler (gerçek zamanlı veya **Cycles/Corona/V-Ray baked lightmap + HDRI/EXR**) | `GLTFLoader` 3B yürüyüş (WASD + bakış), oda ışınlanma, Orijinal/Düzenle geçişi (`B`), tıklayıp seçme + yönlü 15 cm taşıma (`↑↓←→`) + ±90° döndürme (`Q`/`R`) + sıfırlama (`0`) + kaldırma (`Delete`) + kalıcı geri alma (`Ctrl+Z`), **gerçek `.hdr` / `.exr` HDRI IBL + UV2 baked lightmap (gündüz/gece değişimli) + WebGL2 GTAO/SSCS/HDR Bloom/FXAA**, **`360° Gez` (`G`) + Mimari Render tonlaması (`V`)**, **yerleşik 3B Kuşbakışı Maket (`O` / `?gorunum=maket`)**, **Kesintisiz & Oda Oda Otomatik Tur (`P` / `?sunum=1`)**, bulut ve sürüm senkronizasyonu, otomatik 3B yüzey metrajı, gündüz/gece ışığı, QR paylaşım |
| `gaussian-splat-v1` | Gerçek daire/şantiye video veya fotoğraf taramasından üretilen fotogerçekçi **3D Gaussian Splatting** (`.splat` veya 3DGS ikili `.ply`) turları | Sıfır ek paketli yerel WebGL2 3DGS EWA gölgelendiricisi (`RGBA32F` doku + 16-bit doğrusal `O(N)` derinlik sıralaması), gündüz/akşam `.splat` geçişi (`nightSplatUrl`), `upAxis` (`"y" \| "z" \| "-y"`) + `[rx, ry, rz]` terazi ayarı, WASD/sürükle/mobil yürüyüş, oda şeridi, **Otomatik Tur**, **Kat Planı**, **Mimari Render / Gün Işığı / Altın Saat / Orijinal** profilleri ve QR/sosyal medya paylaşımı |
| `pano-360-v1` | D5 / Corona / V-Ray / Blender 360° equirectangular render panoramaları + 360° dış cephe sekansı + tanıtım filmi | `Dış Cephe` 360° sürüklenebilir döner cephe, `Daireyi Gez` (gerçek 360° küre + kapı geçiş okları + dönen görüş konili Mini Kat Planı + Mimari Render profilleri + oda şeridi), `Kat Planı` (`SahnePlanSvg`), `Tanıtım Filmi` ve QR/sosyal medya paylaşımı (`panoramas[]`, `exterior`, `promoVideo`) |

---

## 3. Paket Dosya Yapısı

```text
public/tours/<slug>/
├── pack.json          # Zorunlu — TourPack v1 manifestosu
├── rooms.json         # Opsiyonel — pack.json içinde "roomsFile": "rooms.json" ile ayrılabilir
├── scene.glb          # glb-scene-v1 için ana 3B sahne
├── scene-night.glb    # Opsiyonel — gece sahnesi (yoksa gündüz sahnesi gece aydınlatmasıyla açılır)
├── env-day.hdr        # Opsiyonel — glb.envMapUrl (.hdr / .exr / .webp / .png / .jpg HDRI IBL)
├── env-night.hdr      # Opsiyonel — glb.nightEnvMapUrl (akşam modu HDRI IBL)
├── lightmaps/         # Opsiyonel — Cycles/Corona/V-Ray UV2 baked lightmap görselleri (glb.lightmaps)
├── scene.splat        # gaussian-splat-v1 için 3D Gaussian Splatting sahnesi (.splat veya ikili .ply)
├── scene-night.splat  # Opsiyonel — splat.nightSplatUrl (akşam modu 3DGS sahnesi)
├── kapak.webp         # Kapak ve sosyal medya önizleme görseli
├── plan.webp          # Opsiyonel — plan.kind = "image" seçildiyse kat planı görseli
└── README-PAKET.md    # CLI tarafından oluşturulan paket rehberi
```

### Güvenlik Kuralları
- `slug` yalnızca küçük harf, rakam ve tire (`^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$`) içerebilir ve klasör adıyla birebir eşleşmelidir.
- Tüm dosya yolları (`coverImage`, `gallery[].src`, `plan.src`, `glb.sceneUrl`, `glb.envMapUrl`, `glb.lightmaps.*`, `splat.splatUrl`) `/` ile başlayan güvenli yerel yol olmalıdır (`..`, `//`, `http://`, `javascript:` reddedilir).
- Tüm disk erişimleri `path.resolve` + `path.sep` sınırıyla `public/` ve `public/tours/<slug>/` dizinine hapsedilir.

---

## 4. Kat Planı Modları (`plan.kind`)

1. **`auto-rooms` (En hızlı başlangıç):** Hiç SVG çizmeden `rooms` koordinat ve alanlarından otomatik mimari kat planı, birim bölgeleri ve canlı konum işareti üretir (`src/lib/sanal-tur/plan-auto.ts`).
2. **`image`:** Mevcut mimari kat planı PNG/WebP görselini dünya koordinat sınırlarına (`bounds: [minX, minY, maxX, maxY]`) oturtur.
3. **`svg-paths`:** Mustafa Selvi gibi el çizimi yüksek keskinlikte vektörel SVG duvar ve birim yolları kullanır.

---

## 5. Blender ve Yapay Zekâ 3B İsimlendirme Kuralları (`glb-scene-v1`)

`src/lib/sanal-tur/glb-scene-adapter.ts` her mesh adını (ve üst grup adını) otomatik sınıflandırır:

- **Sabit yapı kabuğu (taşınamaz):** `duvar`, `wall`, `zemin`, `floor`, `tavan`, `ceiling`, `kapi`, `door`, `pencere`, `window`, `cam`, `glass`, `kolon`, `column`, `kiris`, `beam`, `merdiven`, `stair`, `balkon`, `balcony`, `sabit`, `fixed`, `static`.
- **Taşınabilir / düzenlenebilir eşyalar:** `esya_`, `mobilya_`, `item_`, `movable_`, `prop_`, `koltuk`, `sofa`, `masa`, `table`, `sandalye`, `chair`, `yatak`, `bed`, `dolap`, `cabinet`, `tv`, `lamba`, `lamp`, `spot`, `avize`, `musluk`, `lavabo`, `klozet`, `dus`, `hali`, `rug`, `bitki`, `plant`, `tablo`, `ayna`.

> İpucu: Blender'da dışa aktarırken **Y-Up** (glTF varsayılanı) kullanıyorsanız `glb.upAxis: "y"`, Z-Up mimari koordinat sistemi kullanıyorsanız `glb.upAxis: "z"` yazmanız yeterlidir.
> Not: `rooms[].yaw` açısı **radyan** cinsindendir (ör. `0` = `-Z` yönü, `1.57` ≈ 90°, `3.14` ≈ 180°).

### 5.1 Cycles / Corona / V-Ray Baked Lightmap ve HDRI/EXR IBL (`glb-scene-v1`)

`pack.json` içindeki `glb` bloğuna aşağıdaki isteğe bağlı alanları ekleyerek çevrimdışı motorlarda pişirilmiş (baked) ışık haritalarını ve gerçek 32-bit HDRI/EXR gökyüzü yansımalarını etkinleştirebilirsiniz:

- **`envMapUrl` / `nightEnvMapUrl`:** `.hdr` (Radiance), `.exr` (OpenEXR) veya equirectangular `.webp`/`.png`/`.jpg` ortam haritası (otomatik `PMREMGenerator` IBL; yoksa yerleşik `RoomEnvironment` devreye girer).
- **`envMapBackground` / `envMapIntensity`:** HDRI'nin pencereden gökyüzü arka planı olarak görünmesini (`true`) ve yansıma şiddetini (`0–4`) belirler.
- **`lightingMode`:** `"realtime"` (varsayılan gerçek zamanlı güneş + gölge), `"baked-lightmap"` (UV2 `lightMap` aktifken çift difüz parlamayı önlemek için ortam/yarıküre ışıklarını sıfırlayıp HDRI speküler yansımayı korur) veya `"baked-unlit"` (`KHR_materials_unlit` tam baked sahneler).
- **`lightmaps` / `nightLightmaps` + `lightmapIntensity`:** Mesh veya materyal adına göre eşleşen (`tam ad → alt dize → "*" atlas` önceliğiyle) gündüz/gece UV2 ışık haritaları. Mesh üzerinde ikinci UV kanalı (`uv1`) yoksa motor `uv` kanalını otomatik kopyalar.

### 5.2 3D Gaussian Splatting (`gaussian-splat-v1`)

Gerçek mekân taramalarından (Luma, Polycam, Postshot, Nerfstudio/gsplat vb.) çıkan standart **32 baytlık `.splat`** veya standart **3DGS ikili little-endian `.ply`** dosyalarını `driver: "gaussian-splat-v1"` ile doğrudan yayınlayabilirsiniz:

- **`splat.splatUrl` / `splat.nightSplatUrl`:** Ana ve isteğe bağlı akşam 3DGS dosyası.
- **`splat.upAxis` (`"y" | "z" | "-y"`), `splat.scale`, `splat.offset`, `splat.rotation`:** Tarama koordinat sistemini (ör. OpenCV `-y` aşağı veya Blender `z` yukarı) ve terazi eğimini (`yaw` veya `[rx, ry, rz]`) kod yazmadan hizalar.
- **`splat.maxSplats` & `splat.alphaCutoff`:** Geniş sahnelerde istemci akıcılığı için isteğe bağlı splat bütçesi ve şeffaflık eşiği.

---

## 6. CLI İş Akışı

```bash
# 1. Yeni proje iskeleti oluştur (--driver glb | splat | pano; varsayılan: glb)
npm run tourpack:new -- ornek-villa --title "Örnek Villa" --floor "Zemin Kat" --units "1,2"
npm run tourpack:new -- ornek-tarama --driver splat --title "Örnek 3DGS Tarama" --floor "1. Kat" --units "1"

# 2. scene.glb / scene.splat, kapak.webp ve oda koordinatlarını ekledikten sonra SHA-256 özeti üret
npm run tourpack:manifest -- ornek-villa

# 3. Tüm paketleri şema, dosya varlığı ve SHA-256 bütünlüğüne göre doğrula
npm run tourpack:validate
```

---

## 7. API ve Veritabanı Özeti

- **`GET /api/sanal-tur/paketler`** — Tüm geçerli paketlerin hafif özet listesini (`schema: "tour-pack-v1"`, `count`, `packs[]`) döndürür.
- **`GET /api/sanal-tur/paketler/[slug]`** — İlgili paketin tam tanımını döndürür (geçersiz slug: `400`, bulunamayan paket: `404`).
- **Veritabanı (`db/migrations/016_tour_pack_layouts.sql`):**
  - `mustafa-selvi` (`selvi-kat-bin-v1`) geriye dönük tam uyumluluk için mevcut `selvi_layouts` tablosunu kullanmaya devam eder.
  - Tüm yeni TourPack projeleri `tour_layouts (user_id, project_id, scene_version, version, payload, last_room_id, updated_at)` tablosunda proje bazlı izole biçimde saklanır (`src/lib/sanal-tur/layout-store.ts`).
- **Tarayıcı anahtarları:** `tourStorageKey(slug, slot, ownerId)` yardımcı fonksiyonu `mustafa-selvi` için mevcut `selvi.*` anahtarlarını korur, diğer tüm projeler için `tour.<slug>.*` anahtarlarını üretir.
