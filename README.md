# NEF ELT Academic Portal — Yönetim, Domain ve Devir Rehberi

Balıkesir Üniversitesi, Necatibey Eğitim Fakültesi, İngiliz Dili Eğitimi (ELT) bölümü için geliştirilen bağımsız öğrenci paylaşım ve oyunlaştırma (gamification) portalının kaynak kodları ve yönetim kılavuzudur.

- **Canlı Portal Adresi:** https://nefelt.com *(aynı zamanda https://www.nefelt.com · yedek Cloudflare adresi: https://nef-elt.pages.dev)*
- **Destek / Admin E-postası:** `nefelt.portal@gmail.com` *(kayıtlı telefon numarası yoktur; devir sonrası kurtarma bilgisi eklenmesi önerilir)*
- **Altyapı:** Cloudflare Pages + Pages Functions + Cloudflare D1 (ücretsiz katman · **aylık 500 kod/tasarım yayını hakkı**; günlük site içi yönetim işlemleri bu kotadan düşmez)
- **Domain Bilgisi:** `nefelt.com` Cloudflare Registrar üzerinden kayıtlıdır (**25 Aralık 2027** tarihine kadar geçerli, yıllık ~$11.17, **otomatik yenileme kapalı**).

> **Not:** Aktif portal tamamen `public/` (arayüz) ve `functions/` (sunucu API) klasörlerinden çalışır; tüm geliştirme ve yayınlar tek temiz ana dal olan **`main`** üzerinden yürütülür.

---

## 📁 Klasör ve Dosya Haritası

| Yol | Açıklama |
| --- | --- |
| `public/` | Aktif portalın arayüz ve görsel dosyaları (`index.html`, `styles.css`, `campus-banner.jpg`, `logo.png`, `favicon.png`, `og-image.png`, `icon-192.png`, `icon-512.png`, `manifest.json`, `sw.js`). |
| `functions/api/` | Sunucu tarafı API uç noktaları (öğrenci girişi/kayıt/hesap silme, ziyaretçi modu koruması, veritabanı senkronizasyonu, aylık liderlik sıfırlama ve şampiyon kaydı, ardışık seri ve 15 dk mesaj düzenleme doğrulaması, haftalık YDS paketleri, etkinlik fotoğrafları ve admin işlemleri). |
| `schema.sql` | Cloudflare D1 veritabanı tablo şeması. |
| `wrangler.toml` | Cloudflare Pages ve D1 veritabanı bağlantı ayarları. |

> **Önemli Geliştirici / Antigravity Notu:** `public/index.html` artık ağır `cdn.tailwindcss.com` yerine önceden derlenmiş **`public/styles.css`** dosyasını kullanır. `public/index.html` içinde yeni Tailwind sınıfları eklendiğinde yayınlamadan önce **Tailwind CSS v3.4.17** ile `public/styles.css` yeniden derlenmelidir.

---

## ✨ Öne Çıkan Özellikler

- **Sadeleştirilmiş Ana Sayfa:** Birleşik kampüs kapağı (`☰ All Sections`), öne çıkarılmış **Academic Archive + `+ Share a Note`** bandı, **Weekly YDS & Monthly Champions** bandı ve altta sade menü yönlendirme şeridi.
- **İkili Liderlik Tablosu (`This Month` & `All-Time`):** `This Month` her ayın 1'inde otomatik olarak 0'dan başlar; geçen ayın birincisi otomatik olarak **`👑 Monthly Champion`** vitrinine kaydedilir ve profil rozetini alır. Kalıcı `All-Time` XP ve 7 uzun vadeli akademik rütbe asla silinmez.
- **Ardışık Günlük Giriş Serisi (Consecutive Streak):** Günlük girişler ardışık olduğunda seri ilerler (`1 → 2 → ... → 30`, 5'in katlarında +75 XP, 30. günde +100 XP). Gün kaçırılırsa takvim 1. Gün'den başlar ancak **kazanılan XP korunur**.
- **15 Dakika Yazar Düzenleme (`Edit`):** **Chat & Q&A** (ana mesaj + yanıtlar) ve **Video & Podcast** yorumlarında yalnızca mesajı atan kişi ilk **15 dakika** içinde satır içi düzenleme yapabilir. Kontrol sunucu tarafında (`authorUserId` + `createdAt`) yapılır, **`(edited)`** etiketi eklenir ve **0 XP** verir.
- **Mezun Ağı (`Alumni Network`):** Mezunlar `Alumni` statüsüyle (opsiyonel dinamik mezuniyet yılıyla, ör. `Alumni · 2022`) kayıt olur; **Admin onaylı** profil kartlarında şehir, kurum, tavsiye ve tamamen opsiyonel E-posta / LinkedIn / Web bağlantıları paylaşır (özel DM yoktur, aktif öğrenci liderlik yarışının dışında tutulur).
- **Projeler, Posterler & Bölüm Anıları (`Projects & Memories`):** Hocaların toplumsal projeleri, seminer posterleri (tam ekran büyütmeli Lightbox) ve öğrencilerle anılar ayrı `department_memories` tablosu ve `/api/memories` uç noktasıyla hızlı ve ücretsiz çalışır.
- **Sunucu Korumalı XP & Ziyaretçi Gizliliği:** YDS soruları haftada en fazla 1 kez, günlük giriş günde en fazla 1 kez puan verir. Giriş yapmamış ziyaretçiler ders notlarını, sohbeti, duyuruları, ilanları, Video & Podcast, Alumni Network ve Projects & Memories içeriklerini göremez.

---

## 🛠️ Kod Yazmadan Siteden Yapılabilen Admin İşlemleri

Sağ üstteki **`🔒 Admin Login`** butonundan giriş yaptığınızda tepede ince, tek satırlık bir Admin çubuğu (**`ADMIN · Pending · Members · Tools ▾ · Sign Out`**) açılır. **`Tools ▾`** panelinde 6 araç bulunur:

1. **`📋 Pending Approvals` (Onay Merkezi):** Kategori sekmeli (en yeniden eskiye sıralı) **7 içerik türünü** (ders notları, bildirilen YDS soruları, duyuru önerileri, iş/özel ders ilanları, **Video & Podcast önerileri**, **Alumni kartları** ve **Projects & Memories**) onaylayın veya silin.
2. **`👥 Members & Passwords` (Üye Rehberi & Hedef Kitle Özeti):** **Total + Year 1–4 + Alumni** canlı özet kartları, **`All Members`** ve **`By Academic Year`** görünümleri, **`Save Year & Reset 5/5`**, **`🔑 Temp Password`** ve KVKK uyumlu kalıcı **`🗑️ Delete`** (`Deleted Member` anonimleştirmesi notlar, sohbet, duyuru, ilan, Video & Podcast, Projects & Memories ve **aylık şampiyon arşivini** kapsar; Alumni kartı kalıcı silinir).
3. **`📸 Event Photos` (En Fazla 12 Fotoğraf):** Ana sayfadaki etkinlik köşesine fotoğraf yükleyin veya silin (`12/12` sınırında kırmızı uyarı ve otomatik kilit).
4. **`📥 Weekly YDS Pool`:** Haftalık 50 Vocab + 50 Skills soru paketlerini yönetin (her Pazartesi UTC+3 otomatik döner; öğrenci kelime defteri sabit kalır).
5. **`☁️ Cloud & Sync`:** Cloudflare D1 veritabanı bağlantı durumunu kontrol edin.
6. **`🔄 Reset Leaderboard`:** Yeni dönem başında puanları sıfırlayın (hesaplar, notlar ve kelime defterleri korunur; isteğe bağlı kutucukla aylık şampiyon arşivi de temizlenebilir).

**Sekme İçi Ekstra Admin Yetkileri:** Ders ekleme/kaldırma, soru ekleme/silme, sohbet başlığı veya tek cevap silme, Video & Podcast anında yayınlama/onaylama ve tek yorum silme, duyuru/ilan anında yayınlama.

---

## 🌐 Domain (`nefelt.com`) Yenileme ve Devir Notu

- **`nefelt.com` Bitiş Tarihi:** **25 Aralık 2027** *(Cloudflare Registrar, ~$11.17/yıl, **otomatik yenileme kapalı**)*.
- **Yenileme (1–20 Aralık arası):** Cloudflare Dashboard → **Domains → Registration / Manage Domains → `nefelt.com` → Manage → Renew (`1 year`)**. Ödeme sonrası kartınızı **`Manage account → Billing → Payment method`** ekranından silebilirsiniz.
- **Devir Sırasında Güncelleme:** Yeni yönetici **`Domains → Registration → `nefelt.com` → Manage → Contacts`** ve **`Manage account → Billing → Billing address`** alanlarındaki önceki kişisel bilgileri kendi bilgileriyle günceller (`nefelt.portal@gmail.com` e-postası sabit kalır).
- **HTTPS Ayarları:** `Domains → Overview → nefelt.com → SSL/TLS → Edge Certificates` içinde **`Always Use HTTPS` (ON)**, **`Minimum TLS Version` (`TLS 1.2`)** ve **`Automatic HTTPS Rewrites` (ON)** açık tutulmalıdır. Ücretli *ACM / Total TLS / Workers Paid* seçeneklerini **açmayın**.

---

## 🔑 Admin Şifresini Değiştirme & Güvenlik Kuralı

Admin şifresi **kesinlikle GitHub dosyalarında tutulmaz**. Değiştirmek için:

1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Compute → Workers & Pages → `nef-elt` → Settings → Variables and Secrets**.
2. **`ADMIN_PASSWORD`** (hem **Production** hem **Preview**) ve isterseniz açık oturumları kapatmak için **`ADMIN_SECRET`** değerini yenileyip kaydedin.
3. **Deployments → Retry deployment** seçerek aktif edin.

---

## 🔒 KVKK & İsteğe Bağlı Otomatik Şifre Maili

- Sitede **`🛡️ KVKK Aydınlatma · Cloudflare`** metni, kayıt onay kutusu ve öğrencinin kendi şifresiyle hesabını kalıcı silebildiği **`Delete My Account (KVKK)`** bölümü aktiftir.
- İleride istenirse ücretsiz bir Resend hesabı açılıp `nefelt.com` doğrulanarak `RESEND_API_KEY` ve `EMAIL_FROM` değerleri Cloudflare **Variables and Secrets** bölümüne eklenebilir (ücretsiz 100/gün sınırını aşmamak için günlük **95 mail** güvenlik limiti vardır).
