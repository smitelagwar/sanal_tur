# PREFERENCES.md — Kullanıcı Tercihleri ve Çalışma Tarzı

Bu dosya, Hüseyin Günaydın'ın çalışma tarzını ve ürün beklentilerini saklar. **Açıkça belirtilen tercihler** ile **gözleme dayalı muhtemel tercihler** bilinçli olarak ayrı tutulur; kesin olmayan çıkarımlar kalıcı kural yapılmaz.

## 1. Açıkça Belirtilen Tercihler (Kesin)

### İletişim ve İş Birliği
- **Dil ve ton:** Türkçe, samimi, doğal ve doğrudan iletişim.
- **Kısalık:** Ayrıntı istenmedikçe cevaplar çok kısa tutulur; yapılan işler genellikle 2–4 kısa maddeyle özetlenir, uzun teknik dökümler ve işlem günlükleri sohbete basılmaz.
- **Dürüstlük:** Yapılmayan iş yapılmış gibi gösterilmez, hatalar gizlenmez, doğrulanmamış sonuçlar açıkça belirtilir.
- **Bağımsız muhakeme:** Her talep körü körüne onaylanmaz; daha iyi bir yöntem varsa önerilir, risk veya yanlış varsayım görülürse dürüstçe uyarılır.
- **İnisiyatif ve hız:** Makul teknik kararlar için sürekli onay beklenmez; gerçekten önemli bir belirsizlikte danışılır. Zaman, bütçe ve token verimliliği gözetilir.
- **Bilinen kısıtları tekrarlamama:** Kullanıcı AI Studio'nun ortam sınırlarını zaten biliyor; her mesajda aynı kısıtlar tekrarlanmaz. Yalnızca yön değiştirecek, veri kaybı riski taşıyan, önemli bir özelliği engelleyen veya karar gerektiren durumlar bildirilir.

### Mühendislik, Mimari ve Kalite
- **Gerçek mühendislik odağı:** Uygulama vitrin değil, inşaat yüksek mühendisi, mimar, müşteri ve saha ustasının gerçek iş akışına hizmet eden güvenilir bir araçtır.
- **Özgür geliştirme + temiz devir:** AI Studio hızlı ve yaratıcı geliştirme alanıdır (tasarım, özellik, model/malzeme ve performans ilerletmesi yapılır); ancak mimari ve dokümantasyon başka bir ajanın GitHub üzerinden ana portala entegre edebileceği taşınabilirlikte tutulur.
- **Ortam kısıtına boyun eğmeme:** AI Studio'da birebir test edilemeyen (gerçek çoklu cihaz WebRTC, fiziksel mikrofon, üretim DB vb.) gerçek sistem özellikleri kaldırılmaz veya basitleştirilmez; burada mümkün olan en doğru uygulama yazılıp gerçek ortam kontrolü devir listesine bırakılır.
- **Model ve görsel sadakat:** 3B sahne geometrisi, dokular, çözünürlükler, aydınlatma ve malzeme kalitesi düşürülmez veya basitleştirilmez.
- **Bütünlük ve sürümlendirme:** Sahne sürümlendirmesi (`selvi-8ee10db5`), SHA-256 bütünlük doğrulaması ve lisans/kaynak belgeleri (`MODELS.txt`, `LICENSE-2.0.txt`) korunur.
- **Çoklu sanal tur motoru odağı (Kesin):** Geliştirilen tüm sistemler (eşya taşıma, dolap, ölçüm, metraj, paylaşım, Canlı Tur vb.) tek bir projeye değil, portalda yayınlanacak tüm 3B sanal turlara ortak uygulanacak ileri seviye platform işçiliğiyle kurulur; `muhendislik-site` altyapısına doğrudan uyumlu tutulur.
- **Çoklu sanal tur motoru odağı (Kesin):** Geliştirilen tüm sistemler (eşya taşıma, dolap, ölçüm, metraj, paylaşım, Canlı Tur vb.) tek bir projeye değil, portalda yayınlanacak tüm 3B sanal turlara ortak uygulanacak ileri seviye platform işçiliğiyle kurulur; `muhendislik-site` altyapısına doğrudan uyumlu tutulur.
- **Sürdürülebilirlik ve geri entegrasyon:** Ana mühendislik portalına (`smitelagwar/muhendislik-site`) geri dönüşü bozmayacak şekilde orijinal dosya yolları ve veri sözleşmeleri gözetilir; AI Studio uyarlamaları izole tutulur ve geçici konteyner dosyalarına kalıcı bağımlılık kurulmaz.
- **Gerçek test disiplini:** Test kapsamı daraltılmaz, kontroller devre dışı bırakılmaz; yapılan iş mümkün olduğunca gerçek kullanıcı gibi doğrulanır, ortam kaynaklı eksikler kod hatasından ayrılır.

### Ürün ve Kullanıcı Deneyimi
- **Üç ayrı düzen ayrımı:** Normal turdaki kişisel düzen, canlı görüşme ve bitmiş arşiv birbirinden ayrı kalır.
- **Pratik saha kullanımı:** "Video kaydı izlemek" yerine ertesi gün dünkü evin içinde serbestçe gezebilme, katmanlı talimat (Elektrik / Dekorasyon / Şantiye) ve önce/sonra karşılaştırması önceliklidir.
- **İlk bakışta sadelik ve akıcı performans (Kesin):** Lazer, ölçüm ve işaretleme gibi araçlarda çok fazla düğme/seçenek karmaşası istenmez; ilk kez gören birinin bile hiç düşünmeden duvara tıklayıp işaret koyabileceği kadar sade tasarım ve bilgisayarı kasmayan akıcı çalışma esastır.
- **3B sahnede kutusuz, doğrudan amaca yönelik görsellik (Kesin):** 3B sahne üzerinde `Ç-01`, `N-01`, `Ö-01` gibi siyah kod kutucukları kesinlikle istenmez (kayıt detayı `Kayıtlar` listesinden izlenir). `İşaret` verildiğinde açılır pencere çıkmadan yalnızca saf işaret noktası konmalı, `Not` yazılmak istendiğinde ise siyah kutu olmadan doğrudan duvara yazı yazılmalıdır.
- **Hafıza disiplini:** Seçici okuma ile gereksiz token harcamadan proje geçmişi korunur; aynı hatalar ve reddedilmiş yaklaşımlar tekrar edilmez.

## 2. Gözleme Dayalı Muhtemel Tercihler (Kesinleşmemiş — Doğrulandıkça Yukarı Taşınır)

- **Masaüstü + mobil dengesi:** Şantiyede telefon/tablet, ofiste masaüstü kullanımı birlikte düşünüldüğü için dokunmatik ve klavye/fare kontrollerinin eş değer olgunlukta tutulması önemli görünüyor.
- **Aşamalı ilerleme:** Önce mevcut temeli kusursuz oturtup doğrulamak, ardından tek tek somut özellik eklemek tercih ediliyor.
