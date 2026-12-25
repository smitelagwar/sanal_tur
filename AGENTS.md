# AGENTS.md — Çalışma Sözleşmesi

Bu dosya, `muhendislik-site` (**İnşa Blog**) için geliştirilen **Çoklu 3B Sanal Tur Platform Motoru** (referans sahne: Mustafa Selvi) projesinde çalışan her yapay zekâ ajanı için temel çalışma sözleşmesidir. Ayrıntılı hafıza kuralları ve dosya haritası için [MASTER.md](./MASTER.md) dosyasına bak.

## 1. Oturum Başlangıcı (Zorunlu Protokol)

1. Önce bu dosyayı, ardından [MASTER.md](./MASTER.md) ve [docs/STATUS.md](./docs/STATUS.md) dosyalarını oku.
2. Tüm hafıza dosyalarını baştan sona okuma; yalnızca mevcut görevle ilgili Katman 2 belgelerini [MASTER.md](./MASTER.md) içindeki seçici okuma tablosuna göre aç.
3. Uygulamanın gerçek davranışında her zaman güncel kaynak kod ve testleri esas al; eski belgelerdeki notları otomatik yeni talimat sayma.

## 2. Temel Çalışma İlkeleri

- **Çoklu sanal tur platformu yaklaşımı (`T-007` / `ADR-012`):** Bu depo yalnızca tek bir dairenin vitrini değil, ana sitede (`https://muhendislik-site.vercel.app/sanal-tur`) eklenecek **tüm 3B sanal turlarda ortak çalışacak sistemin** üretim laboratuvarıdır (`mustafa-selvi` referans sahnedir). Her yeni özelliği (eşya taşıma, dolap/cihaz, ölçüm/lazer, metraj, paylaşım, Canlı Tur vb.) proje/sahne adından bağımsız, parametreyle (`projectSlug`, katalog/oda/parça verisi) tüm turlara uygulanabilir mimaride geliştir.
- **Mevcut sistemi koru:** Çalışan 3B sahne, 1.168 eşya grubu, hesap/kayıt ve Canlı Tur akışlarını bozma. `src/lib/canli-tur/selvi-8ee10db5.json` içindeki 16 kaynak/JSON dosyasını bilinçli sahne sürümü yükseltmesi olmadan değiştirme.
- **Kullanıcı tercih ve kısıtlarına uy:** Değişiklik öncesi ilgili [PREFERENCES.md](./docs/brain/PREFERENCES.md) ve [RESTRICTIONS.md](./docs/brain/RESTRICTIONS.md) kayıtlarını dikkate al; daha önce reddedilmiş bir yaklaşımı veya kaldırılmış özelliği geri getirme.
- **Dürüst doğrulama:** Gerçekten çalıştırmadığın testi veya görmediğin sonucu doğrulanmış gibi sunma. Kök nedeni bulmadan yüzeysel yamalar yapma; bilinen hataları [MISTAKES.md](./docs/brain/MISTAKES.md) üzerinden kontrol et.
- **Doğrudan entegre edilebilirlik ve taşınabilirlik:** Kullanıcı bu depoyu GitHub üzerinden başka bir yapay zekâ ajanına verip *"bu GitHub reposunu sanal tur'a entegre et"* dediğinde, o ajan `README.md` ve [MIGRATION.md](./MIGRATION.md) üzerinden sohbet geçmişi olmadan ana portala (`smitelagwar/muhendislik-site`) sorunsuz entegre edebilmelidir. Geliştirmeleri taşınabilir, `muhendislik-site` altyapısıyla uyumlu ve geçici konteyner dosyalarına mahkûm olmadan kur; AI Studio'ya özel uyarlamaları `src/lib/aistudio-compat/` altında izole tut ve [MIGRATION.md](./MIGRATION.md) içinde güncel tut.
- **Ortam sınırları geliştirmeyi durdurmaz:** AI Studio'da birebir test edilemeyen (gerçek ağ WebRTC, fiziksel cihaz, üretim DB vb.) özellikleri kaldırma veya basitleştirme; en doğru mühendislik uygulamasını geliştirip burada mümkün olan kontrolleri yap, gerçek ortam doğrulamasını [VERIFICATION.md](./docs/brain/VERIFICATION.md) ve [MIGRATION.md](./MIGRATION.md) içine ekle.
- **Güvenlik:** Markdown hafıza dosyalarına parola, davet bağlantısı, oturum çerezi, API anahtarı veya gerçek veritabanı bağlantı dizgesi yazma.
- **İletişim:** Kullanıcıyla Türkçe, samimi, doğrudan ve çok kısa (genellikle 2–4 kısa madde) konuş; bilinen AI Studio ortam kısıtlarını her mesajda tekrarlama, yalnızca yön değiştiren veya karar gerektiren durumları bildir.

## 3. "Devam Et" ve Yeni Oturum Kurtarma

- Kullanıcı yalnızca **"devam et"** dediğinde [docs/STATUS.md](./docs/STATUS.md) içindeki aktif görevi ve [WORK_LOG.md](./docs/brain/WORK_LOG.md) son kaydını okuyup kaldığın yerden sürdür.
- Bağlam özetlendiğinde veya yeni model/oturum açıldığında önce Katman 1 (`AGENTS.md`, `MASTER.md`, `docs/STATUS.md`), sonra yalnızca aktif görevle ilgili Katman 2 belgeleriyle bağlamı geri kazan.

## 4. Görev Sonu Hafıza Güncellemesi

Her anlamlı görev sonunda [MASTER.md](./MASTER.md) içindeki kontrol listesine göre yalnızca değişen ilgili belgeleri güncelle (`STATUS.md`, gerekirse `WORK_LOG.md`, `MISTAKES.md`, `DECISIONS.md`, `PREFERENCES.md`, `RESTRICTIONS.md`, `INSTRUCTIONS.md`, `CHANGELOG.md`, `MIGRATION.md`). Kod veya karar değişikliği olmayan basit soru-cevaplarda gereksiz dosya düzenleme.
