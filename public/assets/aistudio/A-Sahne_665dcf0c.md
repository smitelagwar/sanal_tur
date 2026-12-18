# Sanal Tur · Sahne · V2

Bu sürümü bağımsız [sanal_tur](https://github.com/smitelagwar/sanal_tur) projesine uygula. Önceki kartlı ana sayfa tarifinin yerini bu belge alıyor. Örneklerin incelendiği sürüm d580f4f. Önce güncel kodu ve proje hafızasını kontrol et, yeni çalışmaları koru.

## 1. Açılış

İlk ekran, kişinin hangi projeyi ve projenin hangi halini açacağını seçtiği bir kütüphane olsun. Başlangıçta evin içine girilmesin, giriş penceresi açılmasın, mikrofon izni sorulmasın. Ziyaretçi projeyi görsün, görselleri ve planı incelesin, isterse tek dokunuşla orijinali gezsin. Hesap sahibi kaldığı yerden devam edebilsin, eski düzenlerine dönebilsin veya uygun düzeni bir usta ile paylaşabilsin.

Şu an tek gerçek proje **Mustafa Selvi**. D10–D15 aynı projenin daireleri. İleride başka bir bina eklendiğinde dizin otomatik büyümeli. Sahte binalar ve “yakında” kartları üretme.

[Mühendislik sistemi Belgeler](https://muhendislik-site.vercel.app/belgeler) bölümünden yalnız çoklu proje seçimi, arama ve önizleme fikrini al. [Turun](https://muhendislik-site.vercel.app/sanal-tur) ve [Canlı Turun](https://muhendislik-site.vercel.app/sanal-tur/canli) mevcut işlevlerini koru. Açılış ekranı için aşağıdaki tasarımı izle.

## 2. Tasarım · Sahne

[Bilgisayar](A-Sahne-Masaustu.png) ve [telefon](A-Sahne-Mobil.png) ana referanslardır. [Kat seçimi](A-Sahne-Plan390.png) ve [kişisel düzenler](A-Sahne-Duzenlerim390.png) yardımcı ekranlardır. Görseller eklenmediyse aşağıdaki ölçülerden ilerle. Bu projenin açılışı için tek tasarım üret.

**Tek proje, masaüstü.** Salon renderı tüm ekranı kenardan kenara kaplar. Daireyi kamerayla gezmeye henüz başlanmaz. Fotoğrafın orta bölgesi kendi ışığında kalır. Yazıların arkasında üst ve alt kenarlardan koyulaşan nötr gölge kullan. Sol altta mimari yayın kapağı gibi iri, sıkı aralıklı beyaz proje adı, sağ altta ince beyaz kat planı. Geniş görselin önüne opak bir içerik kutusu, cam panel veya metin bloğu koyma.

- 1440 × 900 referansında iki yanda 60 px boşluk. Üst sıra yaklaşık 94 px, altına yarı saydam kıl inceliğinde ayraç. Solda üç düşey eğimli kanattan oluşan limon yeşili işaret ve Sanal Tur, ortada gezinme, sağda ayarlar ve hesap. Aktif bölümü küçük bir yeşil nokta gösterir.
- Alt galeri şeridinin yaklaşık 54 px üzerinde ana işlemler. Bir üst satırda Mustafa Selvi, Inter Tight 445, yaklaşık 8.7vw, harf aralığı −.052em, satır yüksekliği 1. Üstünde küçük, okunaklı başlangıç seçimi, kat ve daire sayısı. Uzun proje adlarında dengeli satır kır.
- Tek dolu işlem **Orijinali gez ↗**, 58 px yükseklik, kömür siyahı yazı, #E1FF74 zemin. **Canlı tur başlat** işaretli düz beyaz metin ve yayın simgesi. Kayıt varsa **Düzenime devam et** metin kısayolunu göster. Sağdaki gerçek çizgi planı yaklaşık 250 px, aktif daire yeşil, oda bir konum noktası. Altındaki ayraçta daire adı ve Kat planı ↗.
- Altta yaklaşık 144 px şerit. Solunda sayaç ve oda adı, ortada altı küçük gerçek önizleme, sağda büyütme ve yön okları. Aktif fotoğrafta 3 px boşluklu yeşil kontur. Fotoğraf değişimi 180–240 ms yumuşak geçiş, otomatik oynatma yok.

**Telefon.** Fotoğraf tüm yüksekliği kaplasın. 390 px genişlikte 20 px kenar kullan. Salon fotoğrafının odağı yemek masası ve pencere tarafı, yaklaşık %16 yatay konum. Sabit orta kırpma bazı görsellerde yalnızca boş duvar bırakır. Üstte marka, Projeler ve menü. Alt bölümde daire ve oda seçimi, başlık, gez ve canlı işlemleri. Plan oda seçiciden ulaşılır. Gerekirse daha uzun işlemleri alt satıra taşı. Sayaç ve oklar ilk satırda, küçük görseller aşağıda. Kısa cihazda kaydırmaya izin ver.

Bu yön için [Codrops SlidingHeaderLayout](https://github.com/codrops/SlidingHeaderLayout) görselden dizine geçişi, [v0 Minimal Architecture](https://v0.app/templates/minimal-architecture-firm-editorial-website-YqU0WZeWjDF) fotoğraf üzerindeki tipografiyi ve [Aura Architect Studio](https://www.aura.build/templates/architectu-studio-28) mekânın kadrajını incelemek için kaynak oldu. Bu sitelerden görsel, kod veya marka aktarma.

### Ortak davranışlar

- **Gezinme.** Projeler ⌄ / Düzenlerim / Görüşmelerim. Aynı sayfada bağlamı koru. Projeler, üzerinde çalışılan projeyi ve seçilebilir diğer binaları gösterir. Ayarlar ve hesap görünür kalsın. Mobilde açılır menüde tüm bölümlere erişilsin. Portalın ortak başlığını veya hesap düğmelerini iki defa basma. Arayüz yazılarında Türkçe karakterleri iyi gösteren Manrope 500–700 veya yerel eşdeğer, ikonlarda ince Lucide çizgileri. Ağ zorunluluğu olmadan kullanılabilen lisanslı yerel fontları tercih et.
- **Proje sayısı arttığında.** Birden fazla gerçek bina varsa doğrudan proje dizinini aç. Masaüstünde solda arama ve sırayla kapak küçük resmi, ad, kat bilgisi ve ok içeren satırlar. Sağda seçili binanın büyük fotoğrafı, adı ve **Projeyi aç**. Fareyle üzerine gelmek veya klavye odağı önizlemeyi değiştirir. Tıklama veya Enter ilgili paftayı açar. Mobilde her projeyi küçük kapak ve metinli tek bir satır olarak aç. Arama Türkçe büyük/küçük harfe duyarlı dönüşümü desteklesin. Filtre, kaydırma, seçili proje ve geri dönüşü koru. Tek proje varken dizinde gereksiz arama ve sahte binalar gösterme.
- **Daire ve oda.** D10–D15 ve Kat holü için erişilebilir liste ile gerçek tıklanabilir plan aynı seçimi yansıtsın. Prototipte çizgi planı pieces.json duvarları, map.bin oda numaraları ve rooms.json konumlarından türetildi. Üretimde mevcut planı veya derleme öncesinde üretilen hafif bir SVG’yi kullan. Ağır geometriyi ana sayfaya çekme. Her projede ölçek ve eksen yönünü kendi verisinden doğrula. Varsayılan D10 Salon. Başlangıcı seç turu başlatmaz.
- **Galeri.** Projenin mevcut galeri listesini kullan. İlk görsel Salon.webp. Ekran örneklerinde altı fotoğraf var. Üretimde toplamı gerçek listeden al, tüm resimleri erişilebilir tut. Görünür küçük resimleri ve seçili kapağı uygun boyutta yükle. Oklar, sağ/sol tuşları, tam ekran, Escape ve dokunarak kaydırma çalışsın. Hareket azaltma tercihine uy. Tek tek iç mekânların odak konumunu ayarla. Fotoğraf eksikse başka bir dairenin odasını o oda gibi sunma.
- **Fotoğraf ve hedef ilişkisi.** Kullanıcı hedefi sabitlemediyse kesin daire/oda eşlemesi olan bir fotoğrafı seçmek başlangıç önerisini ve plan noktasını güncelleyebilir. Detay fotoğrafından hangi oda olduğunu tahmin etme. Açıkça plan üzerinden seçilen hedefi daha sonra galeride gezinmek değiştirmesin. Kullanıcı nereden başlayacağını her zaman görsün. Kayda devam etme kendi konumunu kullanır.
- **Hesaplı görünüm.** Düzenlerim masaüstünde sağdan açılan yaklaşık 530 px bir panel, telefonda tam ekran. Güncel düzen üstte. Kaydedilmiş sürümler, ad, son oda, tarih ve küçük önizlemeli satırlar halinde altta. Görsel kişisel kayda ait değilse “Proje görseli” olarak işaretle. Her projeden kendi kaydına hızlı dönüş olsun. Gerçek kaydı olmayan kişiye **Kendi düzenimi oluştur** seçeneğini sun. Ziyaretçiye yalnız kişisel işlemde giriş öner.
- **Erişilebilirlik.** Hedefler en az 44 px. Klavye odağı görünür, etiketler okunur, durumlar salt renk ile anlatılmaz. Panel odağı içeride kalır ve kapanınca açan öğeye döner. Küçük telefonlarda yazıyı kesme. Yükleme, yetki ve hata durumlarını o işlemin yanında kısa anlat.

PNG ve HTML taslakları görsel referanstır. Prototipteki örnek kayıt, oturum, bilgilendirme penceresi, altı resimlik sayaç ve gömülü görsel verilerini kaynak uygulamaya kopyalama. Gerçek işlevleri mevcut Next.js bileşenlerine bağla. Sadece bir resimden oluşan sayfa veya eski büyük yatay kart ve üç kutulu işlem tasarımını üretme.

## 3. Hangi kayıt açılacak?

| Seçim | Görülecek veri | Yazma davranışı |
|---|---|---|
| Orijinali gez | Seçili projenin dağıtılan ilk yerleşimi | Salt okunur. Kişisel düzen ve taslak uygulanmaz. |
| Düzenime devam et | Hesabın o projedeki güncel çalışması | Mevcut sürümlü otomatik kayıt |
| Kayıtlı sürümü incele | Ad vererek saklanan yerleşim | Salt okunur. “Bu sürümden devam et” ayrı ve açık bir seçim. |
| Görüşmeyi incele | Görüşme kapanışındaki yetkili belge | Arşiv izinleri korunur. Kişisel düzenle karışmaz. |
| Canlı tur başlat | Kullanıcının seçtiği düzenin kopyası | Yalnızca yeni görüşmeye yazar. |

**En kritik kullanıcı senaryosu.** Mutfağı dün değiştirdim. Bugün müşteriye orijinali gösterebilmeli, sonra son düzenime tek adımda dönebilmeliyim. Müşteriye gösterdiğim ekran kişisel dosyamı sıfırlamamalı. “Orijinali gez” işlemi “düzeni sıfırla” komutunu asla çalıştırmaz.

### Düzenlerim ve geçmiş

- Mevcut kişisel kaydı kaybetmeden “Güncel düzenim” olarak göster. Kişinin kaydı yoksa kısa açıklama ve oluşturma eylemi göster. Hesaba girmeden kayıt bilgisi gösterme. Kişisel bir işlem seçilirse mevcut giriş/kayıt akışından sonra aynı projeye ve bekleyen eyleme dön.
- Editörde **Sürüm olarak kaydet** eylemiyle adlandırılmış, değişmez bir yerleşim kopyası oluştur. Örnek kullanım “Mutfak A” ve “Mutfak B”. Her kamera hareketinde veya otomatik kayıt vuruşunda yeni sürüm üretme. Adlandırılmış kayıtlar ve güvenli geri dönüş kopyaları ayrı etiketlensin.
- Her kayıtta proje, tarih, ad ve mümkünse son oda. “Ne değişti?” ile orijinale göre eklenen, taşınan, döndürülen ve silinen eşyaları oda bazında gerçek farklardan göster. Oda hesaplanamıyorsa daire düzeyinde göster. Öğe seçimi güvenli bir oda noktasına götürebilir.
- **Orijinal / Seçilen düzen** karşılaştırması aynı bakıştan açılsın. Karşılaştırma salt okunur olsun, çıkınca önceki düzen geri gelsin. Tek renderer yeterli. Gereksiz iki WebGL sahnesi kurma.
- Orijinalden veya eski sürümden çalışma başlatırken mevcut düzen varsa açık onay iste. Önce mevcut çalışmayı kurtarma kopyasına al, sonra yeni güncel düzeni atomik olarak yaz. Bekleyen taslak veya sürüm çakışmasında durumu çözmeden kaydın üzerine yazma. Salt inceleme onay gerektirmez.
- Güncel çalışmayı mevcut biçimde dışa aktarabilmeyi koru. Mevcut sürüm sayacı geçmiş dosyaları saklamıyor. Önceden üzerine yazılmış ve hiçbir yerde saklanmamış düzenleri geri getirmiş gibi gösterme. Daha önce kaydedilmiş görüşmeleri ayrı listele. Otomatik kayıt, adlandırılmış sürüm, yerel taslak ve görüşme arşivi birbirinden anlaşılır şekilde ayrılsın.

### Görüşmelerim ve canlı başlangıç

- “Canlı tur başlat” önce hazırlık açar. Proje, başlangıç düzeni (Orijinal / Güncel düzenim / Adlandırılmış sürüm), paylaşılacak daireler ve katmanlar, başlık. Son onaydan önce oda oluşturma. Seçilen kapsamı tek satırda özetle. Başlangıçta mikrofon kapalı.
- Açık görüşme varsa “Görüşmeye dön” göster. Mühendis ve davetli için izinleri sunucu belirler. Canlıda ustanın kamera kontrolü yok. Lazer ve isteğe bağlı ses korunur. Görüşme kapanınca mevcut özel, işaretli yerler ve serbest inceleme haklarına uy.
- Görüşmelerim içinde canlı ve tamamlanmış kayıtları ayır. Başlık, erişilebilen proje, tarih, katılımcı rolü ve uygun eylemler. Sonuç satırından doğrudan incele. Kullanıcının yetkisi yoksa ayrıntıları ve başkasının kayıtlarını gösterme.
- Ustaya gönderilen mevcut bağlantı katalogda kaybolmamalı. Doğrudan katılım akışını koru. “Davetle katıl” yalnızca desteklenen daveti işler. Yabancı bağlantıya yönlendirme yapma. Davet sırrını geçmiş, log ve analitiğe yazma.
- “JSON içe aktar” var olan canli-tur-v1 inceleme ve özel kopya oluşturma yolunu açsın. selvi-layout-v1 bir kişisel eşya dosyasıdır. Görüşme gibi işleme. Doğrulanmış bir kişisel içe aktarıcı mevcutsa ona yönlendir. Yoksa hangi dosyanın desteklendiğini söyle. Yeni kişisel içe aktarma motoru bu görevin önkoşulu değil.

### Ayarlar

Küçük, işlevsel bir panel yeterli. Örneğin başlangıç ışığı, tur kontrol yardımı ve son odayı hatırlama. Yalnız bağladığın ayarları göster. Tema ve hesap için varsa ortak portal mekanizmasını kullan. Son odayı hatırlamak turu otomatik başlatmasın. Hesaptan çıkış ve hesap değişiminde diğer kullanıcının bilgileri ekranda kalmasın.

## 4. Teknik uygulama ve geri aktarım

Kurulum sırasında AGENTS.md, MASTER.md ve docs/STATUS.md ile ilgili kararları kontrol et. Son kaynak kod farklıysa aşağıdaki yolları güncel karşılıklarına uyarla.

1. Bağımsız projede src/app/page.tsx bugün /sanal-tur sayfasını yeniden dışa aktarıyor. Bağımsız uygulamada / ve /sanal-tur kataloğu açsın. **Ana portala aktarılırken portalın / ana sayfasına dokunma.** Orada yalnız /sanal-tur kataloğu açılır. Tura ait bir alt yol önerisi /sanal-tur/proje/[slug]. Bilinen kimlikleri sunucuda çöz. Geçersiz projede başka projeye sessizce düşme. /sanal-tur/canli, ?id=… ile oturum açılışı ve /sanal-tur/katil#davet=… çalışmaya devam etsin. Mevcut dış bağlantıları geriye uyumlu tut.
2. Yeniden kullanılabilir bir proje kataloğu tanımla. Sabit proje kimliği, URL adı, başlık, kapak, galeri, katlar/daireler, oda kaynağı, sahne sürümü, kullanılabilir özellikler ve gerektiğinde yüklenen görüntüleyici. Ekran bileşenlerine Mustafa Selvi koşulları dağıtma. Proje kimliği ile sahne sürümünü ayır. Selvi arşivlerinin mevcut iç kimliğini koru.
3. Ana ekranda Three.js, eşya kataloğunun ağır geometrileri, WebRTC, mikrofon ve kat paketleri başlatılmasın. İlk açılışta kapak ve gereken küçük görseller yeterli. Otomatik Next ön yüklemelerini de Network panelinde kontrol et. Galeriyi, planı ve görüntüleyiciyi gerektiğinde yükle. Katalogda tam belge yerine küçük yetkili özetler kullan. Hesap hizmeti gecikse veya çevrimdışı olsa bile açık proje ve orijinal tur engellenmesin. Varlık yoksa anlaşılır yeniden deneme sun.
4. src/app/sanal-tur/interior.tsx bugün D10 Salon'dan başlıyor ve geri oku / adresine gidiyor. Başlangıç odasını güvenle parametreleştir. Turdan çıkış /sanal-tur içindeki doğru proje ve sekmeye dönsün. UI üzerindeki geri eylemi, tarayıcı geri tuşu ve tam ekran/FPS kilidinden çıkışı ayır.
5. **Kritik veri koruması** — editor-bar.tsx kullanıcının hesabı varsa storage.ts içindeki connect işlevine otomatik bağlanıyor. Orijinal ve tarihsel görünümde bu bağlantıyı hiç kurma. Geçici kişisel düzeni bir an bile gösterme. Kişisel kayda PUT gitmediğini test et. Kontrolü sadece düğme gizleyerek sağlama. Eski taslak anahtarını (selvi.v1.<owner>) kaybetme, yeni anahtarları kullanıcı ve proje bazında ayır.
6. db/migrations/012_selvi_layout.sql tek kullanıcıya tek güncel satır tutar. GET şu anda owner, version ve layout döndürür. Tarih veya önceki sürüm listesi dönmez. Tarihleri ve özetleri gerçek sunucu verisinden getir. Kalıcı alternatifler için mevcut kaydı koruyan eklemeli migration ve kullanıcı/proje/sahne sürümüne bağlı güvenli kayıt tasarla. Mevcut Selvi hesabı ilk açılışta kaybolmasın. Başka proje eklenince kullanıcı kayıtları karışmasın. Sahipliği oturumdan doğrula, şifreleme, içerik sınırı, 409 çakışma ve kullanıcı silme davranışını koru. Yeni SQL varsa bağımsız PGlite kurulumuna ve dağıtım paketine ekle, portal migration adımını MIGRATION.md'ye yaz. Üretim DB'sinde işlem yapma.
7. Mevcut canli/studio.tsx ve /api/sanal-tur/canli listesini, görüşme başlatma, içe aktarma ve izin denetimlerini paylaş. Katalog için ikinci bir WebRTC veya kimlik sistemi oluşturma. Şu anki görüşme şeması ve doğrulayıcısı Selvi'ye özgü. Başka proje desteklenmeden o projede yanlış daireleri veya canlı kontrolleri gösterme. Yeni kayıt seçilince görüşmeyi o düzenin kapsamla filtrelenen kopyasından başlat.
8. Yeni sayfa için motoru, geometriyi, SHA-256 manifestini veya mevcut iki JSON biçimini gereksiz yere değiştirme. Asıl portalın güncel dalında sanal-tur.css içe aktarımları var. Geri aktarımda koru. Görünümü ayrı ve kapsamı sınırlı CSS ile kur. Ana portaldaki diğer sayfaları etkileme. AI Studio önizleme veritabanı geçiciyse kullanıcının kalıcı kaydı varmış gibi bilgi verme.

## 5. Uygulama sırası ve kabul

Önce katalog, galeri, kat planı, orijinal gezinme ve güvenli geri dönüşü çalıştır. Sonra kişisel kayıtları, adlandırılmış sürümleri ve görüşme erişimini tamamla. Ardından çok proje, cihaz ve hata senaryolarını kontrol et. Sadece statik bir maket veya yeni kapak ekranıyla bırakma.

| Kontrol | Beklenen |
|---|---|
| Hesapsız ilk yükleme | Katalog ve gerçek galeri açılır. Giriş engeli, otomatik ses, kamera ve kat-*.bin isteği yok. |
| Seçim ve geri dönüş | D15 Mutfak ve ayrıca Kat holü seçilir, orası açılır. Geri dönünce proje bulunur. |
| Kaydı olan kullanıcı | Kişisel düzen → Orijinali gez → Kişisel düzen. İlk yerleşim doğru, son düzen değişmemiş, arada kişisel yazma sıfır. |
| Sürüm güvenliği | A'yı kaydet, eşyayı değiştir, B'yi kaydet. A ve B'yi aynı açıdan ayrı ayrı doğrula. Çakışma, bekleyen taslak ve başarısız kayıt dene. Başka hesap özel kayıtları okuyamaz. |
| Görüşme | B ile yalnız D10'u paylaş. Davetli doğru düzeni görür. Görüşme sonunda arşive dön. Bugünkü kişisel değişiklik dünkü arşivi değiştirmez. |
| Arama ve büyüme | Geçici test verisiyle 2 ve 8 proje, boş arama sonucu, Türkçe karakter ve geri dönüş. Gerçek katalogda yalnız Mustafa Selvi. |
| Farklı ekranlar | 320, 390, 768 ve 1440 px, klavye, dokunma, galeri, panel ve geri tuşu. Yatay taşma ve kilitli kaydırma yok. |
| Regresyon | Mevcut tur, editör, sahne bütünlüğü, görüşme ve JSON testlerini, uygun tip kontrolü ve build'i çalıştır. Dış ağ veya mikrofon yoksa yerel ve çoklu tarayıcı kontrollerini sürdür, doğrulanamayanı kısaca kaydet. |

Masaüstü ve mobil ekranı referansla karşılaştır. Özellikle başlık ölçeği, kırpılan odalar, plan konumu, dokunma alanı, uzun isimler ve görsel ağırlığı kontrol et. Farkları düzelt.

Gerekli STATUS, CHANGELOG, MIGRATION ve ilgili İkinci Beyin kayıtlarını değişen bilgilerle güncelle. Gerçek masaüstü ve mobil önizlemeyi göster. Kısa sonuçta yalnız yapılan iş, doğrulama ve önemli kalan sorun yer alsın.

**Kapsam dışı** — Bu aşamada yeni bina modelleme, bina yükleme paneli, yeni portal, sahte örnek projeler, gerçek kullanıcı verisiyle deneme ve yayın yok. Yalnız bağımsız Sanal Tur projesinde çalış.
