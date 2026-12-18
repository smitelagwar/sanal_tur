# IDEAS.md — Gelecek Fikirler Havuzu

Bu dosya ileride değerlendirilebilecek fikirleri saklar. **Burada kayıtlı olması bir özelliğin uygulanmasına izin verildiği anlamına gelmez.** Daha önce reddedilen yaklaşımlar [RESTRICTIONS.md](./RESTRICTIONS.md) içinde izlenir ve yeni gerekçe olmadan tekrar önerilmez.

## Değerlendirmeye Açık Fikirler (Önceki Arşivden Devralınan)

| Fikir | Somut Fayda | Önkoşul / Not | Durum |
|---|---|---|---|
| **Mekanik tesisat katmanı** | Sıcak/soğuk su, gider, radyatör, kombi, klima, boru hattı ve vana konumlarını ayrı katmanda işaretleme | Tesisat sembol seti, katman şema güncellemesi ve model doğrulama | `FİKİR` |
| **İş emri ve PDF çıktısı** | İşaretli oda görseli, kat planında konum, kot, açıklama, malzeme ve adet özeti üretme | Numaralı, onaylı işaretler ve baskı düzeni (ilk sürümde bilinçli olarak ertelendi) | `FİKİR` |
| **Tüm yüzeylere (zemin/tavan) çizim ve lazerden tek tıkla kalıcı işaret** | Yalnız duvarla sınırlı kalmadan tavan/zemin işaretleme ve ustanın lazer noktasını mühendisin tek işlemle kalıcı işarete çevirmesi | `hit-test.ts`, `validate.ts` yüzey kuralları ve şema uyumu | `FİKİR` |
| **İnsan onayı ("Anladım" teyidi)** | `Sahne hazır` teknik bildirimi yerine ustanın belirli talimatı gerçekten gördüğünü/anladığını onaylaması | Yetki ve arşiv veri modeli uzantısı | `FİKİR` |
| **Çoklu sahne sürümü yönlendiricisi** | Yeni model sürümleri eklendiğinde eski `selvi-8ee10db5` arşivlerinin aynı uygulamada açılmaya devam etmesi | Sürüm bazlı manifest/varlık okuyucu haritası | `FİKİR` |
| **Kişisel yerleşim JSON geri yükleme (`selvi-layout-v1`)** | Dışa aktarılan kişisel düzen dosyasını normal tur editörüne tekrar içe aktarabilme | Sürüm/çakışma doğrulaması ve `canli-tur-v1` ayrımının korunması | `FİKİR` |
| **Mimar, ev sahibi ve farklı ekipler için katman bazlı paylaşım** | Görüşme başına yalnızca ilgili meslek katmanını ilgili ekiple paylaşma | İnce erişim sınırları ve sunucu filtrelemesi | `FİKİR` |
| **Farklı projelere genelleme (çoklu proje mimarisi)** | Mustafa Selvi dışındaki bina ve dairelere aynı 3B tur, editör ve Canlı Tur özelliklerini taşıma | Proje kimliği, proje bazlı sürümlü sahne ve manifest yapısı | `FİKİR` |
| **Şeffaf duvar ve disiplin katmanları** | Mimari, statik, elektrik ve mekanik tesisatı şeffaf duvarlarla birlikte inceleme | Koordinat eşlemeli kaynak 3B disiplin modelleri | `FİKİR` |
| **Saha fotoğrafı ve revizyon karşılaştırması** | Şantiyeden çekilen fotoğrafı 3B tasarım açısı ve dünkü talimatla yan yana karşılaştırma | Tarihli referans ve güvenli görsel depolama | `FİKİR` |
| **Daireye özel QR ile iş listesi erişimi** | Şantiyede daire kapısından doğrudan ilgili dairenin izinli iş listesine ulaşma | Kimlik denetimi ve iptal edilebilir erişim bağlantısı | `FİKİR` |
| **Düşük donanım / hafif sahne modu** | Zayıf telefonlarda akıcı kullanım için uyarlanabilir kalite veya alternatif akış | Gerçek cihaz performans/maliyet ölçümleri (`K-001`: varsayılan kalite düşürülmez) | `FİKİR` |
| **Yapay zekâ destekli yazılı iş listesi özeti** | Mühendisin seçtiği yazılı notlardan onaylanabilir görev listesi çıkarma | Açık kullanıcı onayı, veri gizliliği sınırları; ses kaydı varsayma | `FİKİR` |
| **Artırılmış gerçeklik (AR) saha hizalaması** | Telefon kamerasındaki gerçek duvara 3B model işaretlerini hizalama | Kalibrasyon, hata ölçümü ve saha doğrulaması | `FİKİR` |

## Yeni Fikir Önerirken Hatırlatma

Öneri istendiğinde her fikirle birlikte şu üç bilgiyi sun:
1. Kullanıcının sahada yaşadığı hangi somut problemi çözüyor?
2. Geliştirme karmaşıklığı ve ana portala geri entegrasyon etkisi nedir?
3. Hangi somut kabul senaryosuyla doğrulanacak?
