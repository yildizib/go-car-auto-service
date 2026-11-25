# Go Electric V1 — Ürün, ekranlar, veritabanı ve teslim planı

## 1. Ürün ve dokümantasyon

Go Electric, elektrikli otomobil ve van servisleri için online çalışan, çok kiracılı bir SaaS’tır. İlk pilot bir tenant ve bir lokasyonla başlar; mimari birden çok tenant, lokasyon ve API instance’ını ilk günden destekler. Flutter ile Android öncelikli mobil ve macOS/Windows/Linux masaüstü istemcileri geliştirilir; iOS sonraki dağıtım adımıdır. Arayüz Türkçe, İngilizce ve İspanyolcadır.

**Doküman yerleşimi**

Bu dosya birleşik Türkçe çalışma planıdır. Proje içindeki kısa ve normatif belge seti şöyledir:

```text
README.md           Kısa ürün özeti; Türkçe ve İngilizce
AGENTS.md           Kök agent kuralları
docs/PLAN.md        Ürün kararları ve teslim aşamaları
docs/FLOWS.md       Ekran akışları ve Mermaid çizimleri
docs/ERD.md         Veritabanı tasarımı ve Mermaid ERD
docs/WORKFLOW.md    Branch, kalite ve release kuralları
```

`README.md` ürün kapsamını kısa anlatır ve ayrıntılı belgelere bağlantı verir. Proje içindeki ayrıntılı belgeler İngilizcedir; kod ve API adları da İngilizcedir. Karar değiştiğinde ilgili plan, akış, ERD ve iş akışı birlikte gözden geçirilir. Kök dizindeki prose belgeler yalnız `README.md` ve `AGENTS.md` olur.

## 2. Ekran akışları

Aşağıdaki şemalar bu birleşik planın parçasıdır; proje içindeki güncel akış sözleşmesi `docs/FLOWS.md` dosyasındadır. Her ekranda izin verilmeyen eylemler gizlenir; gerçek yetki kontrolünü her istekte sunucu yapar. İşlerin tek bir “sorumlu ustası” yoktur: **her işlem ve kontrol adımı, yapan kişi ve zamanıyla** görünür.

### F1 — Giriş ve aktif lokasyon

Tenant admin personeli geçici parolayla oluşturur. İlk girişte parola değişir. Birden çok üyelik/lokasyon varsa seçim yapılır; aktif lokasyon üst alanda sürekli görünür.

```mermaid
flowchart LR
  A["Giriş"] --> B{"Geçici parola?"}
  B -->|Evet| C["Parolayı değiştir"]
  B -->|Hayır| D["Tenant seç"]
  C --> D
  D --> E["Aktif lokasyon seç"]
  E --> F["Ana ekran"]
```

### F2 — Randevu

Ad, telefon, seçilen randevu tarih/saati ve geliş nedeni yeterlidir; plaka isteğe bağlıdır. Uygulama seçilen zamanı yerel saatte gösterir ve sunucuya UTC ofseti içeren ISO 8601 değerini gönderir (örnek: `2026-11-26T11:30:00+03:00`). Sunucu bu değeri doğrular, UTC ana çevirir ve yalnız `scheduled_at` alanına kaydeder. Randevu sonradan açıldığında API bu UTC anını gönderir; uygulama cihazın yerel saatinde gösterir. Randevu zamanı, sunucunun otomatik oluşturduğu `created_at` ve `updated_at` alanlarından ayrıdır. Müşteri ve araç ana kaydı kabul sırasında eşleştirilebilir. Liste lokasyon ve tarihe göre filtrelenir.

```mermaid
flowchart LR
  A["Lokasyon ve tarihe göre randevu listesi"] --> B["Yeni randevu"]
  B --> C["İletişim ve seçilen randevu saati"]
  C --> D["Ofsetli zamanı gönder; sunucuda UTC kaydet"]
  D --> H["Sonraki okumada API UTC döner; uygulama yerel gösterir"]
  H --> E{"Sonraki eylem"}
  E -->|Düzenle veya iptal| F["Değişikliği audit olayına yaz"]
  E -->|Araç geldi| G["Kabul akışına geç"]
```

### F3 — Müşteri ve araç eşleştirme

Müşteri **kişi veya kurum** olabilir. Kişide ad-soyad/telefon; kurumda şirket adı ve sorumlu kişinin ad-soyadı/telefonu zorunludur. Vergi numarası, e-posta ve T.C. kimlik numarası isteğe bağlıdır. Araç tek bir güncel ana müşteriye bağlıdır; geçmiş ilişkiler saklanır.

```mermaid
flowchart LR
  A["Tenant genelinde ara"] --> B{"Kayıt bulundu mu?"}
  B -->|Evet| C["Müşteri ve aracı seç"]
  B -->|Hayır| D["Kişi veya kurum oluştur"]
  D --> E["Araç oluştur ve müşteriye bağla"]
  C --> F["Eşleşmeyi doğrula"]
  E --> F
```

### F4 — Kamera ve elle veri girişi

Android/iOS’ta VIN, plaka ve kilometre için kamera seçeneği vardır. OCR sonucu aday olarak gösterilir; kullanıcı onaylar veya düzeltir. Başarısız okumada elle giriş yapılır. Masaüstünde elle giriş ve fotoğraf ekleme kullanılır. Kaynak görüntü kabul kaydına bağlanır.

```mermaid
flowchart LR
  A["VIN, plaka veya km alanı"] --> B{"Giriş yolu"}
  B -->|Kamera| C["Görüntü ve OCR"]
  B -->|Elle| F["Elle gir"]
  C --> D{"Aday bulundu mu?"}
  D -->|Evet| E["Göster, düzelt veya onayla"]
  D -->|Hayır| F
  E --> G["Onaylanan değeri kaydet"]
  F --> G
```

### F5 — Araç kabulü

Randevudan gelindiğinde mevcut bilgiler taşınır; doğrudan gelen araçta aynı akış boş formdan açılır. Aracı **teslim eden kişinin ad-soyadı ve telefonu zorunludur**. Kabul eden personel ve tarih/saat oturumdan ve sunucudan alınır. Kilometre bilinmiyorsa neden yazılır.

```mermaid
flowchart LR
  A["Randevu veya doğrudan geliş"] --> B["Müşteri ve araç doğrula"]
  B --> C["Plaka, VIN, km ve geliş nedeni"]
  C --> D["Teslim eden kişi ve fotoğraflar"]
  D --> E["Kabul özetini onayla"]
  E --> F["Sabit lokasyonlu servis ziyareti aç"]
```

### F6 — Servis listesi ve ziyaret detayı

Ayrı iş panosu, usta ataması ve istasyon yönetimi V1’de yoktur. Açık/kapalı/iptal servisler filtreli listede görünür. Detayda işlemler, medya ve audit olaylarından üretilen yerelleştirilmiş zaman çizelgesi vardır. Başka lokasyondaki kayıt okunabilir; yazma atanmış lokasyon ve izinle sınırlıdır. Ziyaret çöp kutusuna taşınmaz; kapatılır veya iptal edilir.

```mermaid
flowchart LR
  A["Filtreli servis listesi"] --> B["Ziyaret detayı"]
  B --> C["İşlemler"]
  B --> D["Fotoğraflar"]
  B --> E["Zaman çizelgesi"]
  C --> F["Yeni işlem ekle"]
```

### F7 — Bakım işlemi

Kilometre uygun şablonları önerir, personel seçer. Yayımlanmış şablon sürümünün maddeleri ziyarete kopyalanır. Her madde `bekliyor`, `yapıldı` veya `uygulanmaz` durumundadır; uygulanmaz için neden gerekir. Maddeyi işaretleyen kişi ve zaman saklanır. Not, fotoğraf ve değişen parçalar bakım işleminin **genel bölümündedir**.

```mermaid
flowchart LR
  A["Bakım ekle"] --> B["Şablon seç"]
  B --> C["Madde kopyasını aç"]
  C --> D["Maddeleri işle"]
  D --> E["Uygulanmaz nedenlerini gir"]
  E --> F["Genel not, fotoğraf ve parçalar"]
  F --> G["Kaydet ve yapanları göster"]
```

### F8 — Şablonsuz işlem

Serbest işlemde kısa başlık ve not veya fotoğraftan en az biri zorunludur. Değişen parçalar isteğe bağlıdır. İşlemi yapan kişi ve sunucunun ürettiği UTC anı kaydedilir; uygulama zamanı cihazın yerel saatinde gösterir.

```mermaid
flowchart LR
  A["Serbest işlem ekle"] --> B["Başlık"]
  B --> C["Not veya fotoğraf"]
  C --> D["İsteğe bağlı parça"]
  D --> E["Önizle ve kaydet"]
  E --> F["Yapan ve zamanı göster"]
```

### F9 — Fotoğraf ve parça ekleme veya geçersiz kılma

Fotoğraf kabul veya işleme bağlanmadan önce önizlenir. Parça eklenirse adı ve sıfırdan büyük miktarı zorunlu, kodu isteğe bağlıdır; stok ve fiyat hesabı yapılmaz. Açık ziyarette işlem, parça veya medya bağlantısını kaldırma `deleted_at`/`deleted_by` ile geri alınabilir silmedir; audit geçmişi korunur. Yetkili kullanıcı ziyaret açıkken çöp kutusundan geri yükleyebilir.

```mermaid
flowchart LR
  A["Açık ziyaret veya işlem"] --> B{"Eylem"}
  B -->|Fotoğraf| C["Seç ve önizle"]
  B -->|Parça| D["Ad ve miktar; kod isteğe bağlı"]
  B -->|Kaldır| G["deleted_at ve deleted_by yaz"]
  C --> E["Bağla ve kaydet"]
  D --> E
  E --> F["Yapanı ve zamanı audit'e yaz"]
  G --> F
```

### F10 — Teslim, kapatma ve iptal

Varsayılan rollerde şef ve tenant admin kapatma/iptal yapar. Kapanışta sonuç özeti, bekleyen kontrol maddelerinin gerekçesi ve aracı teslim alan kişinin ad-soyadı gerekir. Teslim zamanı ve servisten teslim eden personel otomatik kaydedilir. İptal gerekçelidir. Kapalı ziyaret salt okunurdur.

```mermaid
flowchart LR
  A["Açık ziyaret"] --> B{"Kapat veya iptal"}
  B -->|Kapat| C["Sonuç ve eksik madde gerekçeleri"]
  C --> D["Aracı alan kişiyi kaydet"]
  D --> E["Teslim et ve kilitle"]
  B -->|İptal| F["İptal nedenini kaydet"]
```

### F11 — Müşteri, araç ve servis geçmişi

Müşteri/araç tenant içinde bütün lokasyonlarda aranır. Her ziyaretin lokasyonu kesin görünür. İlk teslim edilmiş ziyaretten sonra araç ana verilerini yalnız tenant admin gerekçeli düzeltmeyle değiştirebilir.

```mermaid
flowchart LR
  A["Müşteri veya araç ara"] --> B["Müşteri kartı"]
  B --> C["Araç ve müşteri ilişki geçmişi"]
  C --> D["Lokasyon etiketli ziyaretler"]
  D --> E["İşlemler ve zaman çizelgesi"]
```

### F12 — Kapanmış kayıt düzeltmesi

Tenant admin eski/yeni değeri ve zorunlu gerekçeyi görür. Düzeltme ve eski/yeni değerleri saklayan audit olayı aynı transaction içinde yazılır; kullanıcı timeline’ı audit’ten üretilir. Ayrı amendment veya history tablosu yoktur.

```mermaid
flowchart LR
  A["Kilitli ziyaret veya araç"] --> B["Admin düzeltmesi"]
  B --> C["Eski değer, yeni değer, gerekçe"]
  C --> D["Onayla"]
  D --> E["Kaydı ve audit'i yaz; timeline audit'ten oku"]
```

### F13 — Bakım şablonu yönetimi

Tenant admin şablonun TR/EN/ES metinlerini ve kilometre öneri eşiğini yönetir. Sürüm `draft` veya `published` durumundadır; yayımlama audit olayı üretir ve sürümü dondurur. Ayrı `published_at` tutulmaz; yayımlanma anı audit'ten okunur. Eski ziyaretlerdeki kopya korunur.

```mermaid
flowchart LR
  A["Şablon listesi"] --> B["Yeni şablon veya sürüm"]
  B --> C["Üç dilde başlık ve maddeler"]
  C --> D["Kilometre öneri eşiği"]
  D --> E["Yayımla"]
  E --> F["Yeni işlemlerde kullan"]
```

### F14 — Tenant yönetimi

Her tenant’ın en az bir aktif, korunan Tenant Admin’i vardır. Bu admin yalnız kendi tenant’ının lokasyonlarını, kullanıcılarını, rollerini, hak eşleşmelerini, şablonlarını, ayarlarını ve uygun kayıtların çöp kutusunu yönetir. Son aktif admin kaldırılamaz; korunan rol silinemez. Lokasyon pasifleştirilir; kullanıcı veya kapalı ziyaret çöp kutusuna taşınmaz.

```mermaid
flowchart LR
  A["Tenant yönetimi"] --> B{"Alan"}
  B -->|Kullanıcı| C["Geçici parola, rol, lokasyon"]
  B -->|Rol| D["Sabit hak kataloğundan izin seç"]
  B -->|Lokasyon| E["Oluştur, düzenle, pasifleştir"]
  B -->|Çöp kutusu| G["Uygun kayıtları incele ve geri yükle"]
  C --> F["Kaydet ve audit'e yaz"]
  D --> F
  E --> F
  G --> F
```

### F15 — Audit

Tenant admin yalnız kendi tenant’ının tek, değiştirilemez audit olay akışını filtreler. Başarılı yazmalar, giriş olayları, izin değişiklikleri ve platform destek okumaları kaydedilir; sıradan okumalar kaydedilmez. Personel timeline'ı aynı olayların yetkiyle filtrelenmiş, yerelleştirilmiş görünümüdür.

```mermaid
flowchart LR
  A["Audit listesi"] --> B["Tarih, kişi, lokasyon, kayıt filtresi"]
  B --> C["Olay detayı"]
  C --> D["Eski/yeni değer, gerekçe ve istek kimliği"]
```

### F16 — Platform yönetimi

Platform admin ayrı masaüstü paketinde güçlü MFA ile girer. Tenant ve ilk Tenant Admin’i oluşturabilir. Destek erişimi tenant seçimi, gerekçe ve süre ile açılır; salt okunurdur ve bütün destek okumaları audit’e yazılır.

```mermaid
flowchart LR
  A["Ayrı platform masaüstü paketi"] --> B["MFA ile giriş"]
  B --> C{"Eylem"}
  C -->|Tenant aç| D["Tenant ve ilk admin"]
  C -->|Destek| E["Tenant, gerekçe, süre"]
  E --> F["Salt okunur oturum"]
  F --> G["Her okuma audit'e yazılır"]
```

### F17 — Çöp kutusu ve geri yükleme

Tenant admin yalnız kendi tenant’ındaki geri alınabilir silinmiş kayıtları tür, varsa lokasyon, silen kişi ve zamanla görür. Geri yükleme, güncel tekillik, ilişki, lokasyon ve iş kurallarını yeniden doğrular. Başarılıysa `deleted_at`/`deleted_by` temizlenir, `updated_at`/`updated_by` yazılır ve audit olayı oluşur; çakışmada kayıt çöpte kalır. Geri alınmış hak eşleşmeleri, korunan kullanıcı/rol, lokasyon, kapalı ziyaret, teslim kaydı, yayımlanmış sürüm, oturum ve audit çöp kutusunda yer almaz.

```mermaid
flowchart LR
  A["Tenant çöp kutusu"] --> B["Silinmiş kaydı filtrele ve incele"]
  B --> C["Geri yükle"]
  C --> D{"Güncel kurallar uygun mu?"}
  D -->|Evet| E["Silme alanlarını temizle, güncelleyeni yaz, audit üret"]
  D -->|Hayır| F["Çakışmayı göster; kayıt çöpte kalsın"]
```

## 3. Tam veritabanı modeli

Aşağıdaki dört Mermaid ERD bu planın parçasıdır; proje içindeki güncel ve tüm tabloları bir arada gösteren şema sözleşmesi `docs/ERD.md` dosyasındadır. Her tablonun `id` birincil anahtarı PostgreSQL tarafından üretilen `bigint` türündedir; kimlik ve aktör yabancı anahtarları da `bigint` kullanır. İzin anahtarı ve tenant içi hak eşleştirme anahtarları ayrıca tekildir. API kimlikleri JavaScript sayı hassasiyeti kaybını önlemek için ondalık metin olarak taşır; audit `request_id` alanı yalnız istek ilişkilendirme için UUID olarak kalır. Tenant kapsamlı iş tabloları `tenant_id` taşır; ilişkileri bileşik `(tenant_id, id)` yabancı anahtarlarla kurulur. Diyagramlarda kayıt yaşam döngüsü alanları açıkça gösterilir: değiştirilebilir kayıtlarda değişmez ve dolu `created_at`/`created_by`, ilk güncellemeye kadar boş `updated_at`/`updated_by`; geri alınabilir silinebilenlerde ayrıca `deleted_at`/`deleted_by` vardır. Nullable zaman/aktör çiftleri birlikte boş veya dolu olur; veritabanı bunu kontrol eder. Bu alanları sunucu UTC zamanıyla aynı transaction içinde üretir. `ACTOR` personel, platform yöneticisi veya sistem aktörünü tek referansta toplar. Tek kalıcı olay geçmişi `AUDIT_EVENT` tablosudur; timeline buradan üretilir. Randevu isteği seçilen zamanı UTC ofsetiyle gönderir; sunucu bunu UTC `scheduled_at` olarak kaydeder. API zamanları UTC `Z` ile döner, uygulama cihazın yerel saatinde gösterir. Kalıcı anlar `timestamptz` alanlarıdır; veritabanı saat dilimi dönüşümü yapmaz.

### 3.1 Tenant, kimlik, rol ve destek

```mermaid
erDiagram
  TENANT ||--o{ LOCATION : contains
  TENANT ||--o{ TENANT_MEMBERSHIP : has
  APP_USER ||--o{ TENANT_MEMBERSHIP : joins
  APP_USER ||--o{ AUTH_SESSION : opens
  APP_USER o|--o| ACTOR : represented_by
  PLATFORM_ADMIN o|--o| ACTOR : represented_by
  PLATFORM_ADMIN ||--o{ PLATFORM_SESSION : opens
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_LOCATION : assigned
  LOCATION ||--o{ MEMBERSHIP_LOCATION : allows
  TENANT ||--o{ TENANT_ROLE : defines
  TENANT_MEMBERSHIP ||--o{ MEMBERSHIP_ROLE : receives
  TENANT_ROLE ||--o{ MEMBERSHIP_ROLE : granted
  TENANT_ROLE ||--o{ ROLE_PERMISSION : contains
  PERMISSION_DEFINITION ||--o{ ROLE_PERMISSION : selected
  PLATFORM_ADMIN ||--o{ SUPPORT_SESSION : starts
  TENANT ||--o{ SUPPORT_SESSION : inspected

  ACTOR {
    bigint id PK
    text kind
    bigint app_user_id FK
    bigint platform_admin_id FK
    text system_key
    timestamptz created_at
  }

  TENANT {
    bigint id PK
    text name
    text status
    text default_locale
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  LOCATION {
    bigint id PK
    bigint tenant_id FK
    text name
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  APP_USER {
    bigint id PK
    text login_name UK
    text password_hash
    boolean must_change_password
    timestamptz temp_password_expires_at
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  AUTH_SESSION {
    bigint id PK
    bigint user_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  TENANT_MEMBERSHIP {
    bigint id PK
    bigint tenant_id FK
    bigint user_id FK
    text display_name
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  MEMBERSHIP_LOCATION {
    bigint id PK
    bigint tenant_id FK
    bigint membership_id FK
    bigint location_id FK
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  TENANT_ROLE {
    bigint id PK
    bigint tenant_id FK
    text name
    boolean protected_admin
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  MEMBERSHIP_ROLE {
    bigint id PK
    bigint tenant_id FK
    bigint membership_id FK
    bigint role_id FK
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  PERMISSION_DEFINITION {
    bigint id PK
    text permission_key UK
    text description
    timestamptz created_at
    bigint created_by FK
  }
  ROLE_PERMISSION {
    bigint id PK
    bigint tenant_id FK
    bigint role_id FK
    text permission_key FK
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  PLATFORM_ADMIN {
    bigint id PK
    text login_name UK
    text password_hash
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  PLATFORM_SESSION {
    bigint id PK
    bigint platform_admin_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  SUPPORT_SESSION {
    bigint id PK
    bigint tenant_id FK
    bigint platform_admin_id FK
    text reason
    timestamptz expires_at
    timestamptz ended_at
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
```

V1 izin kataloğu sabittir; tenant admin bu anahtarları kendi rollerine bağlayabilir:

| Alan | İzin anahtarları |
| --- | --- |
| Randevu | `appointment.read`, `appointment.create`, `appointment.update`, `appointment.cancel`, `appointment.delete` |
| Müşteri | `customer.read`, `customer.create`, `customer.update`, `customer.delete` |
| Araç | `vehicle.read`, `vehicle.create`, `vehicle.update_open`, `vehicle.amend_delivered`, `vehicle.delete` |
| Ziyaret | `visit.read`, `visit.create`, `visit.update_open`, `visit.close`, `visit.cancel`, `visit.amend_closed` |
| İşlem | `checklist.apply`, `checklist.update`, `operation.create`, `operation.update_open`, `operation.void_open`, `media.add`, `media.void_open`, `history.read` |
| Tenant yönetimi | `template.manage`, `user.manage`, `role.manage`, `location.manage`, `tenant.settings`, `audit.read` |
| Çöp kutusu | `trash.read`, `trash.restore` |

Platform izinleri `ROLE_PERMISSION` ile tenant rollerine verilemez. `PLATFORM_ADMIN` ve `PLATFORM_SESSION`, personel kimliği olan `APP_USER` ve `AUTH_SESSION` tablolarından ayrıdır. `ACTOR.kind` personel, platform yöneticisi veya sistemdir; ilgili kimlik alanlarından yalnız biri doludur. Ortak oluşturma/güncelleme/silme alanları bu sabit aktöre bağlanır; tenant yazmasında personelin o tenant üyeliği doğrulanır. İlk sistem aktörü bootstrap istisnasıdır. Üyelik, lokasyon ve izin eşleşmeleri `deleted_at`/`deleted_by` ile geri alınır; yeniden hak vermek aynı benzersiz eşleşme satırını yetkili ve audit'li biçimde etkinleştirir, genel çöp kutusundan yapılmaz. Geçici parolanın bitişi yalnız parolaya ait olduğundan `APP_USER.temp_password_expires_at` açık adıyla kalır; oturumların `expires_at` alanı erişim sonudur.

### 3.2 Müşteri, araç, randevu ve ziyaret

```mermaid
erDiagram
  TENANT ||--o{ CUSTOMER : owns
  CUSTOMER ||--o{ CUSTOMER_CONTACT : has
  CUSTOMER ||--o{ VEHICLE_CUSTOMER : linked
  VEHICLE ||--o{ VEHICLE_CUSTOMER : linked
  LOCATION ||--o{ APPOINTMENT : schedules
  CUSTOMER o|--o{ APPOINTMENT : may_match
  VEHICLE o|--o{ APPOINTMENT : may_match
  CUSTOMER ||--o{ SERVICE_VISIT : attends
  VEHICLE ||--o{ SERVICE_VISIT : serviced
  LOCATION ||--o{ SERVICE_VISIT : hosts
  APPOINTMENT o|--o| SERVICE_VISIT : converts
  SERVICE_VISIT o|--o{ SERVICE_VISIT : continues_at_other_location
  SERVICE_VISIT ||--o{ VISIT_HANDOVER : records

  CUSTOMER {
    bigint id PK
    bigint tenant_id FK
    text kind
    text first_name
    text last_name
    text organization_name
    text phone
    text email
    text national_id
    text tax_id
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  CUSTOMER_CONTACT {
    bigint id PK
    bigint tenant_id FK
    bigint customer_id FK
    text full_name
    text phone
    text email
    boolean is_primary
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  VEHICLE {
    bigint id PK
    bigint tenant_id FK
    text plate
    text plate_country
    text normalized_plate
    text vin
    text make
    text model
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  VEHICLE_CUSTOMER {
    bigint id PK
    bigint tenant_id FK
    bigint vehicle_id FK
    bigint customer_id FK
    timestamptz valid_from
    timestamptz valid_to
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  APPOINTMENT {
    bigint id PK
    bigint tenant_id FK
    bigint location_id FK
    bigint customer_id FK
    bigint vehicle_id FK
    text contact_name
    text contact_phone
    text plate_hint
    timestamptz scheduled_at
    text reason
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  SERVICE_VISIT {
    bigint id PK
    bigint tenant_id FK
    bigint location_id FK
    bigint customer_id FK
    bigint vehicle_id FK
    bigint appointment_id FK
    bigint previous_visit_id FK
    text customer_name_snapshot
    text plate_snapshot
    int odometer_km
    text odometer_unavailable_reason
    text complaint
    text result_summary
    text pending_items_reason
    text cancellation_reason
    text transfer_reason
    text status
    timestamptz closed_at
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  VISIT_HANDOVER {
    bigint id PK
    bigint tenant_id FK
    bigint visit_id FK
    text kind
    text person_name
    text person_phone
    text national_id
    text email
    bigint staff_user_id FK
    timestamptz created_at
    bigint created_by FK
  }
```

`CUSTOMER.kind` kişi veya kurumdur. Kişi adı ve telefonu; kurum adı ile tek bir aktif birincil irtibat kişisinin adı ve telefonu zorunludur. Müşteri kimlik/vergi numaraları isteğe bağlıdır; kimlik numaraları hassas veri olarak erişim ve audit ekranlarında korunur. Araçta plaka zorunlu, VIN isteğe bağlıdır. Bir araç için yalnız bir açık `VEHICLE_CUSTOMER` ilişkisi bulunur; eski ilişkiler silinmez. İlişkiyi açan kişi `created_by`, `valid_to` ile kapatan kişi `updated_by` alanındadır. `APPOINTMENT.scheduled_at` seçilen randevu anının UTC değeridir. İstekte UTC ofseti bulunan tarih/saat sunucuda UTC'ye çevrilir; veritabanında ayrıca yerel saat, ofset veya saat dilimi alanı tutulmaz. API `scheduled_at` alanını yalnız UTC döner; uygulama cihazın yerel saatinde gösterir. Randevunun müşteri ve araç bağlantıları kabulde tamamlanabilir; ikisi de doluysa aynı güncel araç-müşteri ilişkisine işaret etmelidir. Bir randevudan en fazla bir ziyaret açılır; `SERVICE_VISIT.appointment_id` dolu olduğunda tekildir ve randevu ile ziyaretin lokasyonu aynı olmalıdır. Ziyaret açılış zamanı `created_at`, gerçek tamamlanma zamanı değişmez `closed_at` alanıdır; sonraki düzeltmeler `updated_at` değerini değiştirebilir. İptalde `closed_at` boş kalır. Ziyaretin lokasyonu açıldıktan sonra değişmez; başka lokasyona geçiş gerekçeyle kapatılan ziyareti `previous_visit_id` üzerinden yeni ziyarete bağlar. Bekleyen kontrol maddesiyle kapanışta `pending_items_reason`, iptalde `cancellation_reason` zorunludur. Ziyaret başına en fazla bir araç bırakma ve bir teslim kaydı olur; bırakan kişinin ad/telefonu, teslim alanın adı zorunludur. Teslim kaydının `created_at` alanı sunucunun ürettiği teslim zamanıdır; ayrı `occurred_at` tutulmaz. Lokasyonlar silinmek yerine pasifleştirilir.

### 3.3 Şablon, işlem, parça, medya ve OCR onayı

```mermaid
erDiagram
  TENANT ||--o{ CHECKLIST_TEMPLATE : owns
  CHECKLIST_TEMPLATE ||--o{ TEMPLATE_REVISION : versions
  TEMPLATE_REVISION ||--o{ TEMPLATE_ITEM : contains
  SERVICE_VISIT ||--o{ SERVICE_OPERATION : contains
  TEMPLATE_REVISION o|--o{ SERVICE_OPERATION : selected_for
  SERVICE_OPERATION ||--o{ OPERATION_CHECKLIST_ITEM : tracks
  TEMPLATE_ITEM o|--o{ OPERATION_CHECKLIST_ITEM : source_of
  SERVICE_OPERATION ||--o{ OPERATION_PART : records
  SERVICE_VISIT ||--o{ VISIT_MEDIA : contains
  SERVICE_OPERATION o|--o{ VISIT_MEDIA : may_attach
  MEDIA_ASSET ||--o{ VISIT_MEDIA : linked
  SERVICE_VISIT ||--o{ INTAKE_CAPTURE : records
  MEDIA_ASSET o|--o{ INTAKE_CAPTURE : source

  CHECKLIST_TEMPLATE {
    bigint id PK
    bigint tenant_id FK
    text code
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  TEMPLATE_REVISION {
    bigint id PK
    bigint tenant_id FK
    bigint template_id FK
    int revision_no
    text title_tr
    text title_en
    text title_es
    int suggest_at_km
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  TEMPLATE_ITEM {
    bigint id PK
    bigint tenant_id FK
    bigint revision_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  SERVICE_OPERATION {
    bigint id PK
    bigint tenant_id FK
    bigint visit_id FK
    bigint template_revision_id FK
    text kind
    text title
    text note
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  OPERATION_CHECKLIST_ITEM {
    bigint id PK
    bigint tenant_id FK
    bigint operation_id FK
    bigint template_item_id FK
    int sort_order
    text label_tr_snapshot
    text label_en_snapshot
    text label_es_snapshot
    text status
    text not_applicable_reason
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  OPERATION_PART {
    bigint id PK
    bigint tenant_id FK
    bigint operation_id FK
    text part_name
    text part_code
    numeric quantity
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  MEDIA_ASSET {
    bigint id PK
    bigint tenant_id FK
    text storage_key
    text mime_type
    bigint size_bytes
    text sha256
    text status
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
  }
  VISIT_MEDIA {
    bigint id PK
    bigint tenant_id FK
    bigint visit_id FK
    bigint operation_id FK
    bigint asset_id FK
    text purpose
    bigint version
    timestamptz created_at
    bigint created_by FK
    timestamptz updated_at
    bigint updated_by FK
    timestamptz deleted_at
    bigint deleted_by FK
  }
  INTAKE_CAPTURE {
    bigint id PK
    bigint tenant_id FK
    bigint visit_id FK
    bigint asset_id FK
    text field_name
    text ocr_candidate
    text confirmed_value
    text decision
    timestamptz created_at
    bigint created_by FK
  }
```

`TEMPLATE_REVISION.status` `draft` veya `published` olur. Yayımlama durum değişikliği ve audit olayı üretir; ayrı `published_at` tutulmaz. Yayımlanmış şablon sürümü değişmez; seçilen madde metinleri işlem maddelerine kopyalanır. Böylece sonraki şablon düzenlemeleri geçmiş ziyaretleri değiştirmez. `INTAKE_CAPTURE` yalnız elle giriş veya OCR onayı/düzeltmesi tamamlandığında oluşturulur; `created_at`/`created_by` onay zamanı/kişisidir. Açık ziyarette işlem, parça veya medya bağlantısı kaldırma `deleted_at`/`deleted_by` ile yapılır.

### 3.4 Tek audit geçmişi ve timeline

```mermaid
erDiagram
  TENANT o|--o{ AUDIT_EVENT : scopes
  ACTOR ||--o{ AUDIT_EVENT : causes
  SERVICE_VISIT o|--o{ AUDIT_EVENT : groups
  SUPPORT_SESSION o|--o{ AUDIT_EVENT : produces

  AUDIT_EVENT {
    bigint id PK
    bigint tenant_id FK
    bigint location_id FK
    bigint visit_id FK
    bigint support_session_id FK
    text action
    text subject_type
    bigint subject_id
    jsonb before_data
    jsonb after_data
    text reason
    text actor_name_snapshot
    uuid request_id
    timestamptz created_at
    bigint created_by FK
  }
```

`AUDIT_EVENT` tek kalıcı olay geçmişidir. `created_at` sunucunun UTC olay zamanı, `created_by` sabit `ACTOR` referansıdır; kişi adı anlık kopyası sonradan değişse de okunabilir. `subject_type`/`subject_id` değişen satırı, `visit_id` ilişkili işlemleri ziyaret timeline’ında birleştirir. Bir isteğin birden çok satır olayı `request_id` ile gruplanır; personel timeline’ı bu olayları TR/EN/ES açıklamaya çevirir ve hassas alanları gizler. Gerekçeli kapalı ziyaret/teslim edilmiş araç düzeltmesinin eski/yeni değerleri audit’te kalır; ayrı history veya amendment tablosu yoktur.

Tenant ve global tablolardaki INSERT/UPDATE/DELETE audit tetikleyicileri, sunucunun transaction bağlamındaki tenant, aktör, istek, eylem, gerekçe ve tek UTC işlem anını kullanır. Aynı sunucu anı o işlemin kayıt metaverisine ve audit olayına yazılır. Bağlam eksikse yazma reddedilir; iş değişikliği ve audit birlikte commit/rollback olur. Giriş ve platform destek okuması bir satır değişikliği üretmediğinde merkezi uygulama akışı audit yazar; destek okuması audit başarısızsa dönmez. Şifre özetleri, token ve sırlar audit JSON’una girmez. `AUDIT_EVENT` güncellenemez, silinemez veya çöpe taşınamaz. Tenant olaylarında `tenant_id` doludur; global giriş/güvenlik ve tenant açılışında boş olabilir ve ayrı yetki yoluyla okunur.

Geri alınabilir silme `deleted_at`/`deleted_by` ile, geri yükleme bu alanları temizleyerek ve `updated_at`/`updated_by` yazarak yapılır; her iki işlem audit’e kaydedilir. Eski silen kişi/zaman audit’te kalır. Geri yüklemede güncel tekillik, ilişki, lokasyon ve son admin kuralları yeniden denetlenir. Çakışmada kayıt çöpte kalır; iş veya audit geçmişini yok eden cascade silme yoktur.

**Tenant veri bütünlüğü:** Tenant tablolarındaki ilişkiler `(tenant_id, id)` bileşik yabancı anahtarlarla kurulur; bu ilişkilerin hedef tablolarında ayrıca tekil `(tenant_id, id)` anahtarı bulunur. PostgreSQL RLS her sorguda tenant sınırını uygular; uygulama veritabanı rolü bu sınırı atlayamaz. Boş olmayan normalize VIN tenant içinde etkin araçlarda tekildir; plaka aranabilir fakat tekil değildir. Genel çöp kutusuna giren tablolarda tekillik `deleted_at IS NULL` için kurulur ve geri yüklemede yeniden sınanır; hak eşleştirme üçlüleri silinmiş durumda da tekildir. Değiştirilebilir kayıtlarda `version` çakışma kontrolü vardır; eski sürümle yazma `409 Conflict` döner. Son aktif Tenant Admin’in kaldırılması transaction içinde engellenir.

## 4. Mimari, izinler ve testler

Implementation structure update: the Flutter client uses `core -> facade -> service -> UI service -> UI` from inner to outer. UI widgets access UI services only, never a service or facade directly. The NestJS modular monolith follows clean architecture: domain and use cases depend on ports; HTTP and TypeORM persistence are adapters. The `infra/` directory holds one-command local Docker Compose startup and versioned VPS container/Compose deployment configuration, with health checks, migrations, private shared media storage, and backup/restore operations. Server domain/use-case coverage and changed-endpoint API/security tests are required by [WORKFLOW.md](WORKFLOW.md).

- **Sunucu:** TypeScript, NestJS, TypeORM ve PostgreSQL modüler monoliti. Kimlik/tenant, müşteri–araç, randevu, servis, şablon, medya ve denetim modülleri; domain ve kullanım senaryoları HTTP/ORM’den ayrılır. Migration’lar sürümlüdür.
- **API:** `/api/v1` REST ve OpenAPI sözleşmesi. Flutter istemcileri aynı sözleşmeyi kullanır. Sunucu instance’ları durumsuzdur ve saatleri senkron tutulur. İlk VPS kurulumunda medya ortak harici HDD mount’unda tutulur; depolama portu ileride S3 uyumlu adaptöre geçebilir.
- **İzin kataloğu:** Resepsiyon ve usta başlangıçta aynı randevu, müşteri, araç kabulü, açık ziyaret, işlem, kontrol listesi, medya ve geçmiş izinlerine sahiptir. Şef ayrıca ziyaret kapatır/iptal eder. Korunan Tenant Admin bütün tenant izinlerine, kapalı kayıt düzeltmesine, kullanıcı/rol/lokasyon/şablon/ayar ve audit yönetimine sahiptir. Tenant admin diğer rolleri değiştirebilir. Platform admin bu rollerin dışındadır.
- **Güvenlik:** Rol adı tek başına yetki vermez; sunucu izin + tenant + lokasyon + kayıt durumu denetler. Platform paketi ayrı dağıtılır; güçlü MFA, süreli ve gerekçeli salt okunur destek oturumu kullanır. İstemcide ekran gizleme güvenlik sınırı değildir. [OWASP yetkilendirme](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).
- **Yedek:** Veritabanı ve medya için şifreli tesis dışı yedek, geri yükleme denemesi ve operasyon belgesi gerekir.

V1 dışında: konuşmayı metne çevirme, çevrimdışı çalışma, web istemcisi, müşteri portalı, stok, fiyat, ödeme, fatura, PDF servis özeti ve iş istasyonu panosu.

Kabul testleri iki tenant arasında erişim engelini; tenant içi lokasyon okuma/yazma sınırlarını; ayrı platform kimliğini; son admin korumasını; rol değişikliğinin hemen etkisini; randevudan tek ziyaret açılmasını; birden çok sunucu örneğinde `bigint` kimlik üretimini ve API kimliklerinin hassasiyet kaybetmeden ondalık metin olarak taşınmasını; ofsetli randevu zamanının sunucuda UTC'ye çevrilmesini; cihaz saati yanlışken otomatik kayıt/audit zamanlarının sunucudan gelmesini; API'nin UTC zaman döndürmesini ve farklı saat dilimlerindeki cihazlarda yerel gösterimi; OCR onay/düzeltme/başarısızlık yollarını; kişi/kurum müşteri ve araç ilişkisi geçmişini; işlem bazında aktör/zamanı; bekleyen madde gerekçeli kapanışı; tek audit geçmişinden timeline üretimini ve gerekçeli düzeltmeyi; geri alınabilir silme, geri yükleme çakışması ve tarihsel kayıt korumasını; eşzamanlı yazma çakışmasını; iki API instance’ından medya erişimini; yedekten geri yüklemeyi ve üç dili kapsar.

## 5. Branch, release ve AGENTS kuralları

Go Electric için `main` yayın, `develop` entegrasyon dalıdır. Branch, issue, PR, kalite kapıları ve release kuralları proje içindeki `docs/WORKFLOW.md` dosyasında tanımlıdır. Bu plan herhangi bir branch, commit, PR veya yayın işlemi için tek başına yetki vermez.

```mermaid
flowchart LR
  A["Issue"] --> B["codex/feature, codex/fix veya codex/chore"]
  B --> C["PR ve CI"]
  C --> D["develop"]
  D --> E["release/server veya release/client"]
  E --> F["PR, review ve release QA"]
  F --> G["main"]
  G --> H["server/vX.Y.Z veya client/vX.Y.Z etiketi"]
  G --> I["main değişikliklerini develop'a geri al"]
```

- `main` yayınlanan durum, `develop` entegrasyon dalıdır. Görev dalları `develop` üzerinden açılır ve PR ile geri döner. Ajanın oluşturduğu dallar `codex/feature/<slug>-<issue>`, `codex/fix/<slug>-<issue>` veya `codex/chore/<slug>-<issue>` biçimindedir. Üretim hotfix’i `main` üzerinden açılır, PR ile `main`e alınır ve `develop`a geri taşınır. `main` veya `develop` üzerine doğrudan commit yoktur.
- Sunucu ve istemci **ayrı SemVer sürümleri** taşır: `server/vX.Y.Z` ve `client/vX.Y.Z`. Release hazırlığı sırasıyla `release/server-vX.Y.Z` veya `release/client-vX.Y.Z` dalında yapılır; `main`e PR ve onaydan sonra etiketlenir. İstemci sürümü Android/masaüstü/iOS paketlerinde ortak ürün sürümüdür; platform build numaraları ayrıdır.
- Sunucu release’i migration uyumluluğu, Docker image, dağıtım, sağlık kontrolü ve geri alma adımlarını kapsar. İstemci release’i Android özel pilot APK’sını, masaüstü paketlerini ve iOS hazır olduğunda kayıtlı cihaz dağıtımını kapsar. `/api/v1` içinde eski kurulu istemcileri kıracak değişiklikler geçiş planı olmadan yayımlanmaz.
- PR kapıları: ilgili server/Flutter format, statik analiz, birim ve PostgreSQL entegrasyon testleri; tenant izolasyonu; uygulama build’leri; değişen dokümanların bağlantı ve Mermaid doğrulaması. Release öncesi gerçek cihaz/masaüstü çekirdek akış testi, yedek ve geri yükleme kontrolü yapılır.
- `AGENTS.md` kısa ve uygulanabilirdir: önce `docs/PLAN.md` ve ilgili akış/ERD/iş akışı belgesini oku; ayrıntılı belgeleri İngilizce ve `docs/` altında tut; davranış değişirse ilgili belgeleri birlikte güncelle; proje dışına kullanıcı izni olmadan erişme; sırları ve kişisel makine yollarını uzak artefaktlara koyma; ilgili kontrolleri çalıştır; kullanıcı açıkça istemedikçe branch/commit/push/PR/merge/tag/deploy/publish yapma. Review, merge ve release kararı kullanıcıdadır.
