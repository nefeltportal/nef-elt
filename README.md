# NEF ELT Academic Portal — Yönetim & Devir Rehberi

Balıkesir Üniversitesi, Necatibey Eğitim Fakültesi, İngiliz Dili Eğitimi (ELT) bölümü için geliştirilen gönüllü öğrenci paylaşım ve çalışma portalının kaynak kodları ve yönetim kılavuzudur.

- **Canlı Portal Adresi:** https://nef-elt.pages.dev
- **Resmi Destek / Admin E-postası:** `nefelt.portal@gmail.com` *(kayıtlı telefon numarası yoktur; devir sonrası kurtarma bilgisi eklenmesi önerilir)*
- **Altyapı:** Cloudflare Pages + Pages Functions + Cloudflare D1 (tamamen ücretsiz katman · **aylık 500 kod/tasarım yayını hakkı**; günlük site içi yönetim işlemleri bu kotadan düşmez)

> **Not:** Kök dizindeki eski `index.html`, `v2.html` ve `logo.png` dosyaları ile `cloudflare-v2` dalı arşiv ve yedek amaçlı olarak **silinmeden ve değiştirilmeden** korunmaktadır. Aktif site `public/` ve `functions/` klasörlerinden çalışır.

---

## 📁 Klasör ve Dosya Haritası

| Yol | Açıklama |
| --- | --- |
| `public/` | Aktif Cloudflare portalının arayüz ve görsel dosyaları (`index.html`, `campus-banner.jpg`, `logo.png`, `favicon.png`, `og-image.png`, `icon-192.png`, `icon-512.png`, `manifest.json`, `sw.js`). |
| `functions/api/` | Sunucu tarafı API uç noktaları (öğrenci girişi/kayıt/hesap silme, ziyaretçi modu koruması, veritabanı senkronizasyonu, haftalık YDS paketleri, etkinlik fotoğrafları ve admin işlemleri). |
| `schema.sql` | Cloudflare D1 veritabanı tablo şeması. |
| `wrangler.toml` | Cloudflare Pages ve D1 veritabanı bağlantı ayarları. |
| `index.html`, `v2.html`, `logo.png` | Eski sürümden kalan arşiv/yedek dosyaları (aktif siteden bağımsızdır). |
| `cloudflare-v2` (dal / branch) | Taşıma sürecinden kalan ek yedek dalı. Ana geliştirme ve yayın dalı artık **`main`** dalıdır. |

---

## 🛠️ Kod Yazmadan Siteden Yapılabilen Admin İşlemleri

Sağ üstteki **`🔒 Admin Login`** butonundan giriş yaptığınızda tepede ince, tek satırlık bir Admin çubuğu (**`ADMIN · Pending · Members · Tools ▾ · Sign Out`**) açılır. **`Tools ▾`** panelinde 6 araç bulunur:

1. **`📋 Pending Approvals` (Onay Merkezi):**
   - Öğrencilerin gönderdiği **5 içerik türünü** (ders notları, bildirilen YDS soruları, duyuru önerileri, iş/özel ders ilanları ve **Video & Podcast önerileri**) onaylayın veya silin.
   - *İpucu:* Ders notunu veya video/podcast bağlantısını onaylamadan önce Google Drive / Slayt linkinin **"Bağlantıya sahip olan herkes · Görüntüleyen"**, YouTube bağlantısının ise **"Liste Dışı (Unlisted) / Herkese Açık"** olarak erişilebilir olduğundan emin olun.
2. **`👥 Members & Passwords` (Üye Rehberi & Hedef Kitle Özeti):**
   - Üstte **Total** + **Year 1–4** canlı özet kartlarını (sayı ve yüzde), **`All Members`** (toplu liste + yıl filtresi) ve **`By Academic Year`** (Year 1–4 gruplu liste) görünümlerini, arama ve kayıt tarihini görüntüleyin.
   - Gerçek şifreler tek yönlü şifrelidir (Admin bile göremez).
   - **`Save Year & Reset 5/5`:** 5 sınıf değiştirme hakkını bitiren öğrencinin sınıfını düzeltip hakkını sıfırlayın.
   - **`🔑 Temp Password`:** Şifresini unutan öğrenciye tek kullanımlık geçici şifre üretin.
   - **`🗑️ Delete`:** Öğrencinin hesabını, e-postasını, liderlik satırını ve özel kelime defterini kalıcı olarak silin (notlar, sohbet mesajları, duyurular, ilanlar ve **Video & Podcast gönderileri/yorumları** **`Deleted Member`** olarak anonimleşir, emoji tepkileri temizlenir; aynı e-posta ileride yeniden kayıt olabilir).
3. **`📸 Event Photos` (En Fazla 12 Fotoğraf):**
   - Ana sayfadaki etkinlik köşesine fotoğraf yükleyin veya silin (otomatik sıkıştırma; `12/12` sınırında kırmızı uyarı ve otomatik kilit).
4. **`📥 Weekly YDS Pool`:**
   - Haftalık 50 Vocab + 50 Skills soru setlerini yönetin (her Pazartesi Türkiye saati, UTC+3 otomatik döner; öğrenci kelime defteri sabit kalır).
5. **`☁️ Cloud & Sync`:**
   - Cloudflare D1 veritabanı bağlantı durumunu kontrol edin.
6. **`🔄 Reset Leaderboard`:**
   - Yeni dönem başında puanları sıfırlayın (hesaplar, notlar ve kelime defterleri korunur).

**Sekme İçi Ekstra Admin Yetkileri:**
- **Academic Archive:** `+ Add Course` / `Remove` (ders ekleme/kaldırma), not onaylama/silme ve tek yorum silme.
- **Weekly Vocab & Skills:** Tekil soru ekleme (`+ Add Question`) ve silme (`Delete Question`).
- **Student Q&A / Chat:** Tüm başlığı silme veya altındaki **tek bir cevabı ayrı ayrı silme (`Delete`)**.
- **`🎙️ Video & Podcast Discussions`:** Onay beklemeden anında video/podcast bağlantısı yayınlama (`+ Post Video / Podcast`), bekleyen öğrenci önerilerini onaylama ve ister tüm gönderiyi ister altındaki **tek bir yorumu ayrı ayrı silme (`Delete`)**. YouTube *(Liste Dışı dahil)*, Google Drive, Spotify, SoundCloud, Vimeo ve `.mp3`/`.mp4` linkleri siteden ayrılmadan sayfa içinde oynatılır; yorum/açılır emoji tepkileri (`😊 React`) oynatmayı kesmez, **0 XP** verir ve ziyaretçilere kilitlidir.
- **Announcements & Jobs:** Onay beklemeden anında duyuru/ilan yayınlama, öneri onaylama ve silme.
- **Leaderboard:** Tek bir satır silme *(hesabın tamamını silmek için `Members & Passwords → Delete` kullanın)*.

---

## 🔒 KVKK Aydınlatma & Kendi Hesabını Silme

- Sitede altbilgide **`🛡️ KVKK Aydınlatma · Cloudflare`** rozeti, detaylı aydınlatma metni (`#kvkkModal`) ve kayıt sırasında zorunlu onay kutusu bulunur.
- Giriş yapmış öğrenciler **`Student Account → Delete My Account (KVKK)`** bölümünden şifrelerini doğrulayarak hesaplarını anında kalıcı olarak silebilir (veya `nefelt.portal@gmail.com` adresinden silme talebi gönderebilir).
- Üye listesi (`Members & Passwords`) ekranında ad-soyad ve e-postalar yer aldığı için ekran görüntüsünü dış gruplarda paylaşmayın.

---

## 🔑 Admin Şifresini Değiştirme (Güvenli Yöntem)

Admin şifresi **kesinlikle GitHub dosyalarında tutulmaz**. Değiştirmek için:

1. [Cloudflare Dashboard](https://dash.cloudflare.com) hesabına giriş yapın.
2. **Workers & Pages** → **`nef-elt`** → **Settings** → **Variables and Secrets** bölümüne gidin.
3. **`ADMIN_PASSWORD`** kaydını (hem **Production** hem **Preview** ortamları için) yeni şifreyle güncelleyip kaydedin.
4. *(İsteğe bağlı)* Açık kalmış tüm eski admin oturumlarını hemen kapatmak için **`ADMIN_SECRET`** değerini de yeni rastgele bir metinle değiştirin.
5. Değişikliğin aktif olması için Cloudflare panelinden **Deployments → Retry deployment** seçin (veya `npx wrangler pages deploy public --project-name=nef-elt --branch=main` çalıştırın).

---

## 🖼️ Ana Sayfa Banner veya Logo Değiştirme

- **Kampüs / Kapak Fotoğrafı (Banner):** `public/campus-banner.jpg` dosyasını aynı dosya adıyla yenisiyle değiştirin (`~100–150 KB`, yatay 16:9 oran önerilir).
- **Logo:** `public/logo.png` dosyasını güncelleyin.
- Değişikliği `main` dalına kaydettikten sonra Cloudflare Pages'e yeniden yayınlayın.

---

## 🌐 Özel Domain Bağlama & Ücretsiz Otomatik Şifre Maili (İsteğe Bağlı)

- **Özel Domain:** Cloudflare Dashboard → **Workers & Pages** → `nef-elt` → **Custom domains** → **Set up a custom domain** adımlarını izleyin.
- **Otomatik Şifre Sıfırlama Maili:** İleride domain aldıktan sonra ücretsiz bir Resend hesabı açıp `RESEND_API_KEY` ve `EMAIL_FROM` değerlerini Cloudflare **Variables and Secrets** bölümüne ekleyebilirsiniz. Sistem, ücretsiz 100 mail/gün sınırını aşmamak için günlük **95 mailde** otomatik olarak duracak şekilde ayarlanmıştır.

---

## 🔒 Önemli Güvenlik Kuralı

- Hiçbir gerçek şifre, API anahtarı veya erişim token'ı **asla** GitHub'daki dosyalara yazılmamalıdır.
- Tüm gizli bilgiler yalnızca Cloudflare Pages → **Settings** → **Variables and Secrets** altında şifreli olarak saklanır.
- Sistemi yeni bir yöneticiye devrederken Cloudflare hesabı/erişimi, `nefelt.portal@gmail.com` e-posta hesabı ve bu GitHub deposunun erişimini devretmenizin ardından yukarıdaki adımlarla Gmail şifresi/kurtarma bilgisi ile `ADMIN_PASSWORD` ve `ADMIN_SECRET` değerlerini yenilemeniz önerilir.
