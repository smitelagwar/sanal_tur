# 3B Sanal Tur Platform Motoru (`muhendislik-site` / İnşa Blog)

Bu depo, **`smitelagwar/muhendislik-site`** (**İnşa Blog** · `https://muhendislik-site.vercel.app/sanal-tur`) portalının **tüm 3B sanal turlarında ortak kullanılacak sanal tur motorunun** geliştirme ve olgunlaştırma laboratuvarıdır.

> **Temel mimari ilke:** Mevcut `mustafa-selvi` sahnesi bu platformun **referans (pilot) 3B sahnesidir**. Burada geliştirilen her yetenek (FPS eşya düzenleme, duvar mesafe/yükseklik ölçümü, parametrik Dolap & Cihaz, Lazer & Ölçüm, Otomatik Metraj, Canlı Tur iş birliği, `/t/[token]` kısa misafir paylaşımı ve QR sunum kartları) yalnızca tek bir proje için değil, **portalda eklenecek tüm yeni 3B sanal turlarda ortak çalışacak şekilde** tasarlanır.

---

## Başka Bir Yapay Zekâ Ajanı Bu Depoyu Ana Siteye Entegre Edecekse

Kullanıcı sana *"bu GitHub reposunu sanal tur'a entegre et"* dediğinde şu sırayı izle:

1. **Tek yetkili entegrasyon rehberini oku:** [MIGRATION.md](./MIGRATION.md) (Bölüm 0, 5, 6 ve 7).
2. **Ne taşınacak, ne taşınmayacak ayrımına kesin uy:**
   - **Taşınacak ürün kodu:** `src/app/sanal-tur/**`, `src/app/t/[token]/**`, `src/app/api/sanal-tur/**`, `src/lib/sanal-tur/**`, `src/lib/canli-tur/**`, `public/fonts/sahne/**`, `db/migrations/014_selvi_layout_versions.sql`, `db/migrations/015_sanal_tur_paylasim.sql` ve `tests/sanal-tur/**`.
   - **ASLA taşınmayacak AI Studio uyumluluk katmanı:** `src/lib/aistudio-compat/**`, `src/app/selvi/**`, `src/app/selvi-8ee10db5/**`, `src/app/{page,layout,globals}.*`, `next.config.ts`, `tsconfig.json`, `scripts/warm-selvi-cache.mjs` ve `belge-hesap` / `dokumantasyon` / `belge-paylasim` içindeki AI Studio adaptör/shim satırları (ana portalda bunların gerçeği zaten vardır).
3. **`muhendislik-site` tarafında yalnız 3 küçük kanca ekle:** `src/lib/site-auth/policy.ts`, `src/proxy.ts` ve `src/components/site-shell.tsx` (`/t/[token]` ve `/t/[token]/gorsel` girişsiz misafir paylaşım yolları için — tam ayrıntı [MIGRATION.md](./MIGRATION.md) Bölüm 6'da).
4. **Bağımlılıklar:** Ana portalın kendi `next`, `react`, `three`, `qrcode`, `@neondatabase/serverless`, `zod`, `bcryptjs`, `radix-ui` sürümleri korunur; ek paket gerekmez (`@electric-sql/pglite` taşınmaz).
5. **Doğrula:** SQL geçişlerini (`014`, `015`) uygula, `MIGRATION.md` Bölüm 7'deki test + `npm run build` komutlarını çalıştır.

## Bu Depoda Geliştirmeye Devam Edecek Ajanlar İçin

1. [AGENTS.md](./AGENTS.md) → çalışma sözleşmesi ve çoklu tur prensibi.
2. [MASTER.md](./MASTER.md) → üç katmanlı proje hafızası haritası ve seçici okuma tablosu.
3. [docs/STATUS.md](./docs/STATUS.md) → anlık durum ve son test sonuçları.
4. [MIGRATION.md](./MIGRATION.md) → ana portal entegrasyon haritası (her yeni ürün dosyası veya SQL geçişi buraya işlenir).
