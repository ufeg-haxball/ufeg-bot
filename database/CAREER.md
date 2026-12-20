# Bonservis ve kariyer

Bu paket V7'nin mevcut yedi mevkisiyle çalışır. Rank, SP, XP ve maç notu hesapları korunur. Premium/yönetici çarpanı yoktur. Başarım, rozet, dönem ödülü, TOTW, web paneli veya Best 7 bot gösterimi bu pakete dahil değildir.

## Kullanım

`!bonservis`, `!rekor`, `!form`, `!kart`, `!kariyer` kendini gösterir. Sonlarına tam oyuncu adı eklenebilir. `!market` / `!topbonservis` ilk 10'u; `!yukselenler` / `!dusenler` son 7 günün değişim toplamlarını gösterir. Tam ad önceliklidir, belirsiz kısmi ad reddedilir. `!karsilastir Deniz Efe` veya `!karsilastir Deniz Yılmaz | Efe Kaya` kullanılabilir. İngilizce karşılıkları: `!value`, `!record`, `!form`, `!card`, `!career`, `!market`, `!rising`, `!falling`, `!compare`. Yanıtlar özel, TR/EN ve mevcut komut bekleme süresiyle çalışır.

Sohbet örneği: `⟦Lv.12 · €4.5M ↑⟧ Profesyonel • Deniz ❯ merhaba`. Kimlik/hesap sorgusu sohbet yolunda çalışmaz. Her alıcı bir mesaj alır; mevcut dil ve yazı boyutu tercihleri için alıcıya özel gönderim korunur. Yönetici unvanı/rengi ve Premium rengi korunur. Takım sohbetinin kapsamı değişmez.

## Hesaplama

Tüm yeni katsayılar `config/rules/player-career.config.js` içindedir. Başlangıç €100K, sınırlar €50K–€1B; maçlık değişim en çok +%8/−%5. Son 5/20 maç ve kariyer ortalaması canlı katılım süresiyle ağırlıklıdır. Kalite %35 kısa form, %25 uzun form, %15 kariyer, %15 sınırlı rol katkısı, %10 istikrar bileşenidir. Hedefe yakınsama ve yüksek değerde direnç uygulanır; gol/asiste ayrıca para primi verilmez.

Ana maçın `ended` sonucunda en az 120 saniye gerçek canlı süre ve geçerli not/takım gerekir. Isınma/little/diziliş/iptal kapsam dışıdır. Bekleyen kulübe oyuncuları, duraklamalar ve seri penaltılar canlı süreye eklenmez. Katılım paydası o maçın yapılandırılmış süresidir; V11'in 900 saniyesi kullanılmaz. Mevcut hükmen sonuç politikası ve seri penaltı galibi aynı sonuç akışından geçer.

Form/trend için 3 kayıt; OVR için 3 uygun maç ve 600 saniye gerekir. 20 maçtan önce geçicidir. Yetenekler canlı süre başına aksiyonlardan hesaplanır, 90 dakikalık önselle 50'ye çekilir. Ölçülmemiş alan `—` gösterilir. En çok canlı süre oynanan rol OVR ağırlıklarını seçer; yedi slotun ayrı canlı süreleri saklanır. Mevcut maç verisinde tackles ve interceptions ayrıdır; yeni hesap bunları birer kez toplar.

## Kalıcı kayıt ve yeniden deneme

Mevcut ortak document repository sözleşmesi JSON, SQLite, PostgreSQL, MySQL, MongoDB ve Supabase tarafından kullanılır. Profil `users/{uid}/profile.career`, public özet `accountIndex/{uid}.career`, kalıcı makbuz `careerResults/{SHA256(JSON.stringify([uid,matchId]))}` konumundadır. Bir oyuncunun profil+indeks+makbuzu aynı `room_document_compare_apply` işlemiyle atomik yazılır. Çakışma güncel profilden yeniden hesaplanır. Bütün oyuncular tek işlemde yazılmaz; kısmi teslimde disk outbox aynı maçı güvenle yeniden dener.

Makbuzlar son 64 maç penceresinden bağımsızdır; profil yalnız son 20 kompakt kaydı tutar. Eski kodla işlenmiş ve eski 64'lük defterden zaten silinmiş sonuçlar geriye dönük olarak teşhis edilemez. Güncelleme öncesi outbox'ı boşaltmak gerekir; eski arşivleri yeni sonuç gibi tekrar teslim etmeyin. Başarısız kayıt başarı bildirimi üretmez. Ağ kopması/yeniden başlatmada bildirim için mutlak exactly-once garantisi yoktur.

Piyasa/isim/makbuz sorguları 10 saniye önbellek kullanır, oyun tick'inde çalışmaz. Haftalık listeler tam kalıcı makbuz geçmişini kullanır. İlk sorgunun maliyeti veri hacmiyle büyür; mevcut belge API'si sıralamayı uygulamada yapar. SQL indeksleri yardımcı sorgular içindir; genel belge API'sinin bu indekslerle otomatik sıralama yaptığı iddia edilmez.

## Kurulum ve eski hesaplar

Yeni kurulumda mevcut `npm run db:setup` yeterlidir; JSON varsayılandır. Supabase'in mevcut `room_document_compare_apply` fonksiyonu ve sunucu yetkileri gerekir. Mevcut şema/RLS değiştirilmez. Veritabanı istemcisi oyuncuya açılmaz; komutlar yalnız public futbol alanlarını döndürür.

Ek SQL indeksleri için sağlayıcının `setup/sql/career-v1.sql` dosyası kullanılabilir. Dosyalar mevcut verileri silmeden tekrar uygulanabilir. JSON/MongoDB mevcut benzersiz kayıt anahtarını ve atomik repository sözleşmesini kullanır.

Eski hesaplarda alan yoksa €100K ve boş gerçek geçmiş gösterilir. Eski toplamlar sahte maç/form/trend üretmez. İsteğe bağlı toplu başlangıç alanı ekleme:

```sh
node scripts/backfill-career.js
node scripts/backfill-career.js --apply --provider json --backup /guvenli/yedek/career-oncesi.json
```

İlk komut salt okunur kuru çalışmadır. İkinci komutta sağlayıcı mevcut ayarla aynı olmalı, yedek dosyası yeni olmalıdır. İşlem yazmadan önce profil/indeks yedeğini oluşturur. Değer €100K'dır; istatistiklerden ek bonservis türetilmez. Alan zaten varsa atlanır. JSON dosya kilidi nedeniyle bot kapalı olmalıdır. Yedekler kişisel veri içerir: paylaşım ZIP'ine eklemeyin.

## Doğrulama

`node --test tests/unit/player-career.test.js tests/integration/career-persistence.test.js tests/integration/career-commands.test.js` ile hesap, eşzamanlılık, yeniden başlatma, eski makbuz, cevap kaybı, outbox ve komut senaryoları çalışır. Tüm mevcut testler: `npm test`.

9 Aralık 2026 genel test sonucu: 2.746 test, 2.737 başarılı, 0 hata, uzak test bağlantısı tanımlanmayan 9 test atlandı. Eski sohbet testleri bonservis alanını bekleyecek şekilde güncellendi; Premium yetki testinde komutun özel yanıtını ölçmeden önce gecikmiş giriş anonsunun tamamlanması beklendi.

JSON ve SQLite gerçek yerel depolamayla; Supabase sözleşmesi sentetik fixture ile doğrulanır. SQLite indeksleri iki kez uygulanarak ve UID/maç benzersizliğiyle test edilir. PostgreSQL/MySQL/Supabase indeks betikleri bu ortamda gerçek sunucuya uygulanmadı.

`node scripts/simulate-career.js` iki tam yerel V7 maçını gerçek native fizik motoru ve bağımsız state karşılaştırmasıyla çalıştırır. Son doğrulama: biri üç gol farkıyla, biri seri penaltılarla biten iki maç; 22.458 fizik adımı, 140 kayma, 9 giriş ve 10 çıkış, iki mevki değişimi, 6 seri penaltı denemesi. Seri penaltılarda normal gol/asist ve canlı sürenin artmadığı ayrıca denetlendi. State farkı ve callback hatası 0; kapanışta oturum ve timer 0. Gerçek maç sonuçları repository sözleşmesine kaydedildi ve tekrar teslimde yeni ödül oluşmadı. Kimlik/veritabanı uzak ağ yerine sentetik Supabase sınırıyla çalıştı.

Canlı PostgreSQL/MySQL/MongoDB/Supabase bağlantısı bu kontrollerden çıkarılamaz. Uzak sağlayıcılar için mevcut izole `UFEG_TEST_*_URL` entegrasyon ortamı kullanılmalıdır.
