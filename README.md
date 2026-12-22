# NEF ELT Academic Portal — Yönetim & Devir Rehberi

Balıkesir Üniversitesi, Necatibey Eğitim Fakültesi, İngiliz Dili Eğitimi (ELT) bölümü için geliştirilen resmi olmayan öğrenci paylaşım ve çalışma portalının kaynak kodları ve yönetim kılavuzudur.

- **Canlı Portal Adresi:** https://nef-elt.pages.dev
- **Resmi Destek / Admin E-postası:** `nefelt.portal@gmail.com`
- **Altyapı:** Cloudflare Pages + Pages Functions + Cloudflare D1 (tamamen ücretsiz katman)

> **Not:** Kök dizindeki eski `index.html`, `v2.html` ve `logo.png` dosyaları ile `cloudflare-v2` dalı arşiv ve yedek amaçlı olarak **silinmeden ve değiştirilmeden** korunmaktadır. Aktif site `public/` ve `functions/` klasörlerinden çalışır.

---

## 📁 Klasör ve Dosya Haritası

| Yol | Açıklama |
| --- | --- |
| `public/` | Aktif Cloudflare portalının arayüz ve görsel dosyaları (`index.html`, `campus-banner.jpg`, `logo.png`, `favicon.png`, `og-image.png`, `icon-192.png`, `icon-512.png`, `manifest.json`, `sw.js`). |
| `functions/api/` | Sunucu tarafı API uç noktaları (öğrenci girişi/kayıt, ziyaretçi modu koruması, veritabanı senkronizasyonu, haftalık YDS soru paketleri, etkinlik fotoğrafları ve admin işlemleri). |
| `schema.sql` | Cloudflare D1 veritabanı tablo şeması. |
| `wrangler.toml` | Cloudflare Pages ve D1 veritabanı bağlantı ayarları. |
| `index.html`, `v2.html`, `logo.png` | Eski sürümden kalan arşiv/yedek dosyaları (aktif siteden bağımsızdır). |
| `cloudflare-v2` (dal / branch) | Taşıma sürecinden kalan ek yedek dalı. Ana geliştirme ve yayın dalı artık **`main`** dalıdır. |

---

## 🛠️ Kod Yazmadan Siteden Yapılabilen Admin İşlemleri

Sağ üstteki kilit (Admin) simgesinden **Admin Panel**'e giriş yaparak kodlara dokunmadan şu işlemlerin tamamını yapabilirsiniz:

1. **Haftalık YDS Soru Paketleri Ekleme / Güncelleme:**
   - Haftalık 50 Vocab + 50 Skills soru setlerini yönetin.
   - Paketler her Pazartesi (Türkiye saati, UTC+3) otomatik olarak döner.
   - Öğrencilerin kendi kelime defterine (`Notebook`) eklediği kelimeler **her zaman sabit kalır**, haftalık dönüşümden etkilenmez.
2. **Etkinlik Fotoğrafları (En Fazla 12 Fotoğraf):**
   - Ana sayfadaki etkinlik köşesine fotoğraf yükleyin veya silin.
   - Görseller tarayıcıda otomatik sıkıştırılır.
   - **12/12** sınırına ulaşıldığında sistem kırmızı uyarı gösterir ve yeni yüklemeyi otomatik olarak kilitler; yeni fotoğraf için önce eski bir fotoğrafı silmeniz gerekir.
3. **Öğrenci Yönetimi:**
   - Şifresini unutan öğrenciye tek kullanımlık geçici şifre üretin (`nefelt.portal@gmail.com` üzerinden gelen talepler için).
   - Yıl sonu sınıf değiştirme hakkını (**5 hak**) yanlışlıkla dolduran öğrencinin sınıfını manuel olarak düzeltin.
4. **Liderlik Tablosu (Leaderboard) Sıfırlama:**
   - Yeni dönem başında rekabetin eşit başlaması için liderlik tablosunu tek tıkla sıfırlayın.
5. **İçerik & Sohbet Moderasyonu:**
   - Ders notu, duyuru ve iş ilanlarını onaylayın veya silin.
   - Sohbet (`Chat`) başlıklarının altındaki tekil mesajlara ayrı ayrı müdahale edip silin.

---

## 🔑 Admin Şifresini Değiştirme (Güvenli Yöntem)

Admin şifresi **kesinlikle GitHub dosyalarında tutulmaz**. Değiştirmek için:

1. [Cloudflare Dashboard](https://dash.cloudflare.com) hesabına giriş yapın.
2. **Workers & Pages** → **`nef-elt`** → **Settings** → **Variables and Secrets** bölümüne gidin.
3. **`ADMIN_PASSWORD`** kaydını (hem **Production** hem **Preview** ortamları için) yeni şifreyle güncelleyip kaydedin.
4. *(İsteğe bağlı)* Açık kalmış tüm eski admin oturumlarını hemen kapatmak isterseniz **`ADMIN_SECRET`** değerini de yeni rastgele bir metinle değiştirin.
5. Değişikliğin aktif olması için siteyi bir kez yeniden yayınlayın:
   - Cloudflare panelinden son dağıtımın yanındaki menüden **Retry deployment** seçin, **veya**
   - Bilgisayardan şu komutu çalıştırın:
     ```bash
     npx wrangler pages deploy public --project-name=nef-elt --branch=main
     ```

---

## 🖼️ Ana Sayfa Banner veya Logo Değiştirme

- **Kampüs / Kapak Fotoğrafı (Banner):** `public/campus-banner.jpg` dosyasını aynı dosya adıyla yenisiyle değiştirin. Hızlı açılış için yatay **16:9** oranında ve yaklaşık **100–150 KB** boyutunda bir JPEG görsel önerilir.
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
- Sistemi yeni bir yöneticiye devrederken Cloudflare hesabı/erişimi, `nefelt.portal@gmail.com` e-posta hesabı ve bu GitHub deposunun erişimini devretmenizin ardından yukarıdaki adımlarla `ADMIN_PASSWORD` ve `ADMIN_SECRET` değerlerini yenilemeniz önerilir.
