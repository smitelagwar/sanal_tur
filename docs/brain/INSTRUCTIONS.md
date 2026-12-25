# INSTRUCTIONS.md — Önemli Kullanıcı Talimatları Arşivi

Yalnızca proje yönü, mimari sınırlar ve kalıcı kararlar açısından önem taşıyan kullanıcı talimatları kronolojik olarak (`T-xxx`) kaydedilir. Sıradan sohbetler buraya yazılmaz.

---

### T-001 — Mevcut 3B Sanal Tur ve Canlı Tur uygulamasını birebir AI Studio'ya taşıma
- **Tarih:** 2026-12-18
- **Durum:** `AKTİF` (Tamamlandı — temel referans)
- **Talimat:** `smitelagwar/muhendislik-site` deposundaki 3B Sanal Tur, 3B Eşya Düzenleme ve Canlı Tur modüllerini orijinal dosya yolları, 3B modeller, dokular, testler ve ana siteye geri entegrasyon uyumu korunarak AI Studio ortamına taşı. Yeni özellik veya tasarım değişikliği yapmadan önce çalışan ve doğrulanmış temel oluştur.
- **İlgili:** [MIGRATION.md](../../MIGRATION.md), [PROJECT.md](../../PROJECT.md)

### T-002 — Tek-kopya sahne optimizasyonu ve bütünlük koruma şartları
- **Tarih:** 2026-12-18
- **Durum:** `AKTİF` (Uygulandı)
- **Talimat:** `public/selvi/` ve `public/selvi-8ee10db5/` içindeki 53 ortak dosyanın birebir aynı olduğu doğrulandı. İkili dosya tekrarını kaldır, ancak:
  - Model kalitesini, geometriyi ve dokuları düşürme.
  - Orijinal URL yollarını, sahne sürümlendirmesini, SHA-256 doğrulamasını ve lisans dosyalarını koru.
  - Doğrudan `rooms.json` importları ve test bağımlılıklarını (`assets.ts`, `studio.tsx`, `validate.ts`, `document.ts`, `document.test.ts`) bozma.
  - AI Studio'ya özel uyarlamaları izole tut ve `MIGRATION.md` içine kaydet.
- **İlgili:** [DECISIONS.md](./DECISIONS.md) (`ADR-005`), [RESTRICTIONS.md](./RESTRICTIONS.md) (`K-001`, `K-002`)

### T-003 — Yeni özelliklere geçmeden önce kapsamlı geriye dönük denetim
- **Tarih:** 2026-12-18
- **Durum:** `AKTİF` (Tamamlandı)
- **Talimat:** İlk talimattan bu yana yapılan tüm işleri tekrar denetle; eksik, gizli hata veya tutarsızlık varsa yeni geliştirmelere geçmeden önce kapat ki bir daha geriye dönülmesin.
- **Sonuç:** `local-pg.ts` yeniden başlatma hatası, kalan `src/instrumentation.ts` ve belge tutarsızlıkları yakalanıp düzeltildi; 52/52 dosya eşleşmesi, 7 birim ve 2 kullanıcılı Canlı Tur akışı doğrulandı.

### T-004 — Üç katmanlı "İkinci Beyin" kalıcı proje hafızası kurulumu
- **Tarih:** 2026-12-18
- **Durum:** `AKTİF` (Tamamlandı)
- **Talimat:** Uygulamanın özelliklerini değiştirmeden önce repo içinde gerçek Markdown dosyalarıyla 3 katmanlı İkinci Beyin sistemini (`AGENTS.md`, `MASTER.md`, `docs/STATUS.md`, `docs/brain/*`, `PROJECT.md`, `CHANGELOG.md`, `MIGRATION.md`) kur. Boş şablon bırakma; yalnızca doğrulanmış bilgilerle doldur, UI'da gösterme ve sonraki görevlerde seçici okuma + görev sonu otomatik güncelleme ile aktif kullan.
- **İlgili:** [AGENTS.md](../../AGENTS.md), [MASTER.md](../../MASTER.md), [RESTRICTIONS.md](./RESTRICTIONS.md) (`K-008`)

### T-005 — Uzun vadeli GitHub devir prensibi ve AI Studio ortam sınırları çalışma modeli
- **Tarih:** 2026-12-18
- **Durum:** `AKTİF` (Kalıcı çalışma prensibi)
- **Talimat:**
  1. AI Studio'yu özgür geliştirme ortamı olarak kullan (tasarım, yeni özellik, model/malzeme ve performans ilerletmeleri yapılacak); ancak projeyi ileride bütün dosyalarıyla yeni bir GitHub deposuna aktarıp yerel/ana proje erişimli başka bir yapay zekâ ajanına vererek `muhendislik-site` içerisine entegre edeceğiz.
  2. Taşınabilir mimari kur; depo adı/ortamdan bağımsız ve geçici konteyner dosyalarına mahkûm olmadan ilerle. `MIGRATION.md` dosyasını sohbet geçmişini bilmeyen bir ajanın doğrudan uygulayabileceği yaşayan devir rehberi olarak yönet.
  3. AI Studio'nun ortam sınırları (gerçek ağ WebRTC, fiziksel cihaz, üretim DB vb.) yüzünden geliştirmeyi durdurma veya gerçek sistem özelliklerini kaldırma/basitleştirme; mümkün olan en doğru uygulamayı geliştirip gerçek ortam kontrollerini `VERIFICATION.md` / `MIGRATION.md` içine not et.
  4. Bilinen AI Studio ortam kısıtlarını her mesajda tekrarlama; yalnızca yön değiştiren, veri kaybı riski taşıyan, önemli bir özelliği engelleyen veya kullanıcı kararı gerektiren durumları bildir.
- **İlgili:** [MIGRATION.md](../../MIGRATION.md), [VERIFICATION.md](./VERIFICATION.md), [RESTRICTIONS.md](./RESTRICTIONS.md) (`K-010`, `K-011`)

### T-006 — Ana Mühendislik Portalı Kalıcı Referansları ve Misafir Paylaşım Mimarisi
- **Tarih:** 2026-12-25
- **Durum:** `AKTİF` (Kalıcı referans)
- **Portal Bilgileri (Kamusal — Parola/Sır Tutulmaz):**
  - **Marka adı:** `İnşa Blog`
  - **Canlı site adresi:** `https://muhendislik-site.vercel.app`
  - **Sanal Tur adresi:** `https://muhendislik-site.vercel.app/sanal-tur`
  - **GitHub deposu:** `https://github.com/smitelagwar/muhendislik-site` (`main` dalı)
  - **Erişim modeli:** Site geneli `src/proxy.ts` + `src/lib/site-auth/policy.ts` ile oturum kapısı (`/giris`) arkasındadır. Misafir/herkese açık paylaşımlar tek harfli belirteç yollarıyla çalışır (`/p/[token]` dokümantasyon, `/b/[token]` belge PDF, **`/t/[token]` 3B sanal tur** + `/t/[token]/gorsel` OG önizleme görseli).
  - **Güvenlik kuralı:** Yönetici giriş bilgileri repo veya hafıza dosyalarına kesinlikle yazılmaz (`AGENTS.md` §2).
- **İlgili:** [MIGRATION.md](../../MIGRATION.md), `src/lib/sanal-tur/share.ts`, `src/lib/sanal-tur/share-store.ts`

### T-007 — Çoklu Sanal Tur Platform Motoru Vizyonu ve Tek Komutla Portal Entegrasyonu
- **Tarih:** 2026-12-25
- **Durum:** `AKTİF` (Ana stratejik yön)
- **Talimat:**
  1. Kullanıcı bir yandan yapay zekâ yardımıyla **birden fazla yeni 3B sanal tur** üretiyor; bu depoda geliştirilen eşya taşıma, dolap/cihaz, ölçüm/lazer, metraj, paylaşım, QR, Canlı Tur ve katalog sistemlerinin tamamı **yalnızca Mustafa Selvi için değil, portalda yer alacak tüm sanal turlarda geçerli ortak sistem** olarak tasarlanacaktır (`mustafa-selvi` referans/pilot sahnedir).
  2. Mevcut canlı mühendislik sitesi (`muhendislik-site`) bize gerçek altyapıyı (Next.js, Neon, `/giris` giriş politikası, `/p/[token]`–`/b/[token]` paylaşım deseni, `site-shell` vb.) görüp ona tam uyumlu, ileri seviye işçilik üretmemiz için gösterildi; asıl geliştirme burada sürdürülecektir.
  3. Tüm yeni mimari, dosya yapısı, veritabanı tabloları (`project_slug` kapsamlı) ve belgeler (`README.md`, `MIGRATION.md`), ileride bu GitHub deposu başka bir yapay zekâ ajanına verilip *"bu GitHub reposunu sanal tur'a entegre et"* dendiğinde, o ajanın konuyu hemen anlayıp ana siteye kayıpsız ve zahmetsiz entegre edebileceği netlikte tutulacaktır.
- **İlgili:** [README.md](../../README.md), [MIGRATION.md](../../MIGRATION.md), [DECISIONS.md](./DECISIONS.md) (`ADR-012`), [ROADMAP.md](./ROADMAP.md)
### T-007 — Çoklu Sanal Tur Platform Motoru Vizyonu ve Tek Komutla Portal Entegrasyonu
- **Tarih:** 2026-12-25
- **Durum:** `AKTİF` (Ana stratejik yön)
- **Talimat:**
  1. Kullanıcı bir yandan yapay zekâ yardımıyla **birden fazla yeni 3B sanal tur** üretiyor; bu depoda geliştirilen eşya taşıma, dolap/cihaz, ölçüm/lazer, metraj, paylaşım, QR, Canlı Tur ve katalog sistemlerinin tamamı **yalnızca Mustafa Selvi için değil, portalda yer alacak tüm sanal turlarda geçerli ortak sistem** olarak tasarlanacaktır (`mustafa-selvi` referans/pilot sahnedir).
  2. Mevcut canlı mühendislik sitesi (`muhendislik-site`) bize gerçek altyapıyı (Next.js, Neon, `/giris` giriş politikası, `/p/[token]`–`/b/[token]` paylaşım deseni, `site-shell` vb.) görüp ona tam uyumlu, ileri seviye işçilik üretmemiz için gösterildi; asıl geliştirme burada sürdürülecektir.
  3. Tüm yeni mimari, dosya yapısı, veritabanı tabloları (`project_slug` kapsamlı) ve belgeler (`README.md`, `MIGRATION.md`), ileride bu GitHub deposu başka bir yapay zekâ ajanına verilip *"bu GitHub reposunu sanal tur'a entegre et"* dendiğinde, o ajanın konuyu hemen anlayıp ana siteye kayıpsız ve zahmetsiz entegre edebileceği netlikte tutulacaktır.
- **İlgili:** [README.md](../../README.md), [MIGRATION.md](../../MIGRATION.md), [DECISIONS.md](./DECISIONS.md) (`ADR-012`), [ROADMAP.md](./ROADMAP.md)
