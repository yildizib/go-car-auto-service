> **Superseded.** This Turkish draft describes an earlier Flutter-based plan. The current plan is [PLAN.md](PLAN.md) and the technical design is [superpowers/specs/2026-12-29-pwa-platform-design.md](superpowers/specs/2026-12-29-pwa-platform-design.md). Do not update this file.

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

Ad, telefon, servis lokasyonundaki yerel tarih/saat ve geliş nedeni randevu için yeterlidir; plaka isteğe bağlıdır. Lokasyonun IANA saat dilimi formda açıkça gösterilir. İstemci yerel tarih/saat, lokasyonun saat dilimi kimliği ve seçilen randevu anında geçerli UTC ofsetini gönderir. Sunucu saat diliminin lokasyonla eşleştiğini doğrular; yaz saati geçişindeki var olmayan saatleri reddeder, iki kez yaşanan saatte seçilen ofseti kullanır ve randevuyu UTC ana olarak kaydeder. Bu belirsiz saatte kullanıcıya iki olasılık gösterilir. Müşteri ve araç ana kaydı kabul sırasında eşleştirilebilir. Liste lokasyon ve o lokasyondaki yerel güne göre filtrelenir; sunucu gün sınırlarını UTC aralığına çevirir. Randevu ekranı lokasyon saatini ve saat dilimini etiketler.

```mermaid
flowchart LR
  A["Lokasyon gününe göre randevu listesi"] --> B["Yeni randevu"]
  B --> C["İletişim ve lokasyonun yerel saati"]
  C --> D["Saat dilimi/ofset doğrula; UTC kaydet"]
  D --> E{"Sonraki eylem"}
  E -->|Düzenle veya iptal| F["Değişikliği geçmişe yaz"]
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

Ayrı iş panosu, usta ataması ve istasyon yönetimi V1’de yoktur. Açık/kapalı/iptal servisler filtreli listede görünür. Detayda işlemler, medya ve zaman çizelgesi vardır. Başka lokasyondaki kayıt okunabilir; yazma atanmış lokasyon ve izinle sınırlıdır.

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

Fotoğraf kabul veya işleme bağlanmadan önce önizlenir. Parça eklenirse adı ve sıfırdan büyük miktarı zorunlu, kodu isteğe bağlıdır; stok ve fiyat hesabı yapılmaz. Açık kayıtta fotoğraf/parça geri alma, geçmişi silmeden geçersiz kılma olarak kaydedilir.

```mermaid
flowchart LR
  A["Ziyaret veya işlem"] --> B{"Ekle"}
  B -->|Fotoğraf| C["Seç ve önizle"]
  B -->|Parça| D["Ad ve miktar; kod isteğe bağlı"]
  C --> E["Bağla ve kaydet"]
  D --> E
  E --> F["Yapan ve zamanı kaydet"]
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

Tenant admin eski/yeni değeri ve zorunlu gerekçeyi görür. Önceki değer silinmez; amendment, kullanıcı timeline’ı ve audit birlikte yazılır.

```mermaid
flowchart LR
  A["Kilitli ziyaret veya araç"] --> B["Admin düzeltmesi"]
  B --> C["Eski değer, yeni değer, gerekçe"]
  C --> D["Onayla"]
  D --> E["Amendment, timeline ve audit"]
```

### F13 — Bakım şablonu yönetimi

Tenant admin şablonun TR/EN/ES metinlerini ve kilometre öneri eşiğini yönetir. Yayımlanmış sürüm değişmez; yeni sürüm açılır. Eski ziyaretlerdeki kopya korunur.

```mermaid
flowchart LR
  A["Şablon listesi"] --> B["Yeni şablon veya sürüm"]
  B --> C["Üç dilde başlık ve maddeler"]
  C --> D["Kilometre öneri eşiği"]
  D --> E["Yayımla"]
  E --> F["Yeni işlemlerde kullan"]
```

### F14 — Tenant yönetimi

Her tenant’ın en az bir aktif, korunan Tenant Admin’i vardır. Bu admin yalnız kendi tenant’ının lokasyonlarını, kullanıcılarını, rollerini, hak eşleşmelerini, şablonlarını ve ayarlarını yönetir. Son aktif admin kaldırılamaz; korunan rol silinemez.

```mermaid
flowchart LR
  A["Tenant yönetimi"] --> B{"Alan"}
  B -->|Kullanıcı| C["Geçici parola, rol, lokasyon"]
  B -->|Rol| D["Sabit hak kataloğundan izin seç"]
  B -->|Lokasyon| E["Oluştur, düzenle, pasifleştir"]
  C --> F["Kaydet ve audit'e yaz"]
  D --> F
  E --> F
```

### F15 — Audit

Tenant admin yalnız kendi tenant’ının audit olaylarını filtreler. Başarılı yazmalar, giriş olayları, izin değişiklikleri ve platform destek okumaları kaydedilir; sıradan okumalar kaydedilmez.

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

## 3. Tam veritabanı modeli

Aşağıdaki dört Mermaid ERD bu planın parçasıdır; proje içindeki güncel şema sözleşmesi `docs/ERD.md` dosyasındadır. Tenant kapsamlı iş tabloları `tenant_id` taşır; ilişkileri bileşik `(tenant_id, id)` yabancı anahtarlarla kurulur. Diyagramlar ortak alanları kısaltır: kimlikli değiştirilebilir tablolarda `id UUID`, `created_at`, `updated_at`, `version`; ilişki tablolarında bileşik anahtar; yalnız eklenen olay tablolarında `id UUID` ve `created_at` bulunur. Otomatik zamanları (`created_at`, `updated_at`, kabul/teslim, timeline ve audit) istemci değil sunucu UTC olarak üretir; API UTC `Z` döner, uygulama cihazın yerel saatinde gösterir. Randevu tek istisnadır: lokasyonda seçilen yerel saat sunucuda UTC ana çevrilir; randevu ekranı lokasyon saatini ayrıca etiketler. Kalıcı anlar `timestamptz` alanlarıdır. Veritabanı iş kuralı olarak saat dilimi dönüşümü yapmaz.

### 3.1 Tenant, kimlik, rol ve destek

```mermaid
erDiagram
  TENANT ||--o{ LOCATION : contains
  TENANT ||--o{ TENANT_MEMBERSHIP : has
  APP_USER ||--o{ TENANT_MEMBERSHIP : joins
  APP_USER ||--o{ AUTH_SESSION : opens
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

  TENANT {
    uuid id PK
    text name
    text status
    text default_locale
  }
  LOCATION {
    uuid id PK
    uuid tenant_id FK
    text name
    text time_zone
    text status
  }
  APP_USER {
    uuid id PK
    text login_name UK
    text password_hash
    boolean must_change_password
    timestamptz temp_password_expires_at
    text status
  }
  AUTH_SESSION {
    uuid id PK
    uuid user_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
  }
  TENANT_MEMBERSHIP {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    text display_name
    text status
  }
  MEMBERSHIP_LOCATION {
    uuid tenant_id FK
    uuid membership_id FK
    uuid location_id FK
  }
  TENANT_ROLE {
    uuid id PK
    uuid tenant_id FK
    text name
    boolean protected_admin
    text status
  }
  MEMBERSHIP_ROLE {
    uuid tenant_id FK
    uuid membership_id FK
    uuid role_id FK
  }
  PERMISSION_DEFINITION {
    text permission_key PK
    text description
  }
  ROLE_PERMISSION {
    uuid tenant_id FK
    uuid role_id FK
    text permission_key FK
  }
  PLATFORM_ADMIN {
    uuid id PK
    text login_name UK
    text password_hash
    text status
  }
  PLATFORM_SESSION {
    uuid id PK
    uuid platform_admin_id FK
    text refresh_token_hash
    timestamptz expires_at
    timestamptz revoked_at
  }
  SUPPORT_SESSION {
    uuid id PK
    uuid tenant_id FK
    uuid platform_admin_id FK
    text reason
    timestamptz expires_at
    timestamptz ended_at
  }
```

V1 izin kataloğu sabittir; tenant admin bu anahtarları kendi rollerine bağlayabilir:

| Alan | İzin anahtarları |
| --- | --- |
| Randevu | `appointment.read`, `appointment.create`, `appointment.update`, `appointment.cancel` |
| Müşteri | `customer.read`, `customer.create`, `customer.update` |
| Araç | `vehicle.read`, `vehicle.create`, `vehicle.update_open`, `vehicle.amend_delivered` |
| Ziyaret | `visit.read`, `visit.create`, `visit.update_open`, `visit.close`, `visit.cancel`, `visit.amend_closed` |
| İşlem | `checklist.apply`, `checklist.update`, `operation.create`, `operation.update_open`, `operation.void_open`, `media.add`, `media.void_open`, `history.read` |
| Tenant yönetimi | `template.manage`, `user.manage`, `role.manage`, `location.manage`, `tenant.settings`, `audit.read` |

Platform izinleri `ROLE_PERMISSION` ile tenant rollerine verilemez. `PLATFORM_ADMIN` ve `PLATFORM_SESSION`, personel kimliği olan `APP_USER` ve `AUTH_SESSION` tablolarından ayrıdır.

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
    uuid id PK
    uuid tenant_id FK
    text kind
    text first_name
    text last_name
    text organization_name
    text phone
    text email
    text national_id
    text tax_id
    text status
  }
  CUSTOMER_CONTACT {
    uuid id PK
    uuid tenant_id FK
    uuid customer_id FK
    text full_name
    text phone
    text email
    boolean is_primary
  }
  VEHICLE {
    uuid id PK
    uuid tenant_id FK
    text plate
    text plate_country
    text normalized_plate
    text vin
    text make
    text model
    text status
  }
  VEHICLE_CUSTOMER {
    uuid id PK
    uuid tenant_id FK
    uuid vehicle_id FK
    uuid customer_id FK
    timestamptz valid_from
    timestamptz valid_to
    uuid changed_by FK
  }
  APPOINTMENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid customer_id FK
    uuid vehicle_id FK
    text contact_name
    text contact_phone
    text plate_hint
    timestamptz scheduled_at
    text scheduled_zone_id
    text reason
    text status
  }
  SERVICE_VISIT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid customer_id FK
    uuid vehicle_id FK
    uuid appointment_id FK
    uuid previous_visit_id FK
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
    timestamptz opened_at
    timestamptz closed_at
  }
  VISIT_HANDOVER {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    text kind
    text person_name
    text person_phone
    text national_id
    text email
    uuid staff_user_id FK
    timestamptz occurred_at
  }
```

`CUSTOMER.kind` kişi veya kurumdur. Kişi adı ve telefonu; kurum adı ile tek bir aktif birincil irtibat kişisinin adı ve telefonu zorunludur. Müşteri kimlik/vergi numaraları isteğe bağlıdır; kimlik numaraları hassas veri olarak erişim ve audit ekranlarında korunur. Araçta plaka zorunlu, VIN isteğe bağlıdır. Bir araç için yalnız bir açık `VEHICLE_CUSTOMER` ilişkisi bulunur; eski ilişkiler silinmez. `LOCATION.time_zone` zorunlu IANA kimliğidir. `APPOINTMENT.scheduled_at` UTC andır; `scheduled_zone_id` randevu açılırken lokasyonun IANA dilimini saklar, çünkü `timestamptz` giriş dilimini korumaz. Lokasyonun saat dilimi daha sonra düzeltilirse mevcut randevunun UTC anı ve saklı saat dilimi kendiliğinden değişmez. Yerel saat ayrıca saklanmaz. Randevunun müşteri ve araç bağlantıları kabulde tamamlanabilir; ikisi de doluysa aynı güncel araç-müşteri ilişkisine işaret etmelidir. Bir randevudan en fazla bir ziyaret açılır; `SERVICE_VISIT.appointment_id` dolu olduğunda tekildir ve randevu ile ziyaretin lokasyonu aynı olmalıdır. Ziyaretin lokasyonu açıldıktan sonra değişmez; başka lokasyona geçiş gerekçeyle kapatılan ziyareti `previous_visit_id` üzerinden yeni ziyarete bağlar. Bekleyen kontrol maddesiyle kapanışta `pending_items_reason`, iptalde `cancellation_reason` zorunludur. Ziyaret başına en fazla bir araç bırakma ve bir teslim kaydı olur; bırakan kişinin ad/telefonu, teslim alanın adı zorunludur. Lokasyonlar silinmek yerine pasifleştirilir.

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
    uuid id PK
    uuid tenant_id FK
    text code
    text status
  }
  TEMPLATE_REVISION {
    uuid id PK
    uuid tenant_id FK
    uuid template_id FK
    int revision_no
    text title_tr
    text title_en
    text title_es
    int suggest_at_km
    timestamptz published_at
  }
  TEMPLATE_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid revision_id FK
    int sort_order
    text label_tr
    text label_en
    text label_es
  }
  SERVICE_OPERATION {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid template_revision_id FK
    text kind
    text title
    text note
    uuid created_by FK
  }
  OPERATION_CHECKLIST_ITEM {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    uuid template_item_id FK
    int sort_order
    text label_tr_snapshot
    text label_en_snapshot
    text label_es_snapshot
    text status
    text not_applicable_reason
    uuid updated_by FK
    timestamptz updated_at
  }
  OPERATION_PART {
    uuid id PK
    uuid tenant_id FK
    uuid operation_id FK
    text part_name
    text part_code
    numeric quantity
    uuid added_by FK
    timestamptz voided_at
  }
  MEDIA_ASSET {
    uuid id PK
    uuid tenant_id FK
    text storage_key
    text mime_type
    bigint size_bytes
    text sha256
    text status
    uuid uploaded_by FK
  }
  VISIT_MEDIA {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid operation_id FK
    uuid asset_id FK
    text purpose
    uuid linked_by FK
  }
  INTAKE_CAPTURE {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid asset_id FK
    text field_name
    text ocr_candidate
    text confirmed_value
    text decision
    uuid confirmed_by FK
    timestamptz confirmed_at
  }
```

Yayımlanmış şablon sürümü değişmez; seçilen madde metinleri işlem maddelerine kopyalanır. Böylece sonraki şablon düzenlemeleri geçmiş ziyaretleri değiştirmez.

### 3.4 Timeline, amendment ve audit

```mermaid
erDiagram
  TENANT ||--o{ RECORD_HISTORY : owns
  TENANT ||--o{ RECORD_AMENDMENT : owns
  TENANT o|--o{ AUDIT_EVENT : scopes
  APP_USER ||--o{ RECORD_HISTORY : acts
  APP_USER ||--o{ RECORD_AMENDMENT : amends
  APP_USER o|--o{ AUDIT_EVENT : causes
  PLATFORM_ADMIN o|--o{ AUDIT_EVENT : causes
  SERVICE_VISIT o|--o{ RECORD_HISTORY : timeline
  SERVICE_VISIT o|--o{ RECORD_AMENDMENT : amended
  VEHICLE o|--o{ RECORD_AMENDMENT : amended
  SUPPORT_SESSION o|--o{ AUDIT_EVENT : produces

  RECORD_HISTORY {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid location_id FK
    text subject_type
    uuid subject_id
    text event_code
    jsonb event_data
    uuid actor_user_id FK
    text actor_name_snapshot
    uuid request_id
    timestamptz occurred_at
  }
  RECORD_AMENDMENT {
    uuid id PK
    uuid tenant_id FK
    uuid visit_id FK
    uuid vehicle_id FK
    jsonb before_data
    jsonb after_data
    text reason
    uuid actor_user_id FK
    timestamptz occurred_at
  }
  AUDIT_EVENT {
    uuid id PK
    uuid tenant_id FK
    uuid location_id FK
    uuid actor_user_id FK
    uuid actor_platform_admin_id FK
    uuid support_session_id FK
    text action
    text subject_type
    uuid subject_id
    jsonb before_data
    jsonb after_data
    text reason
    uuid request_id
    timestamptz occurred_at
  }
```

Her başarılı iş değişikliği, kullanıcı timeline’ı ve teknik audit aynı transaction içinde yazılır. Timeline kısa, yerelleştirilebilir açıklama ve o zamanki kişi adını taşır; audit eski/yeni değerleri, aktörü ve istek kimliğini taşır. Sunucu olay anlarını UTC üretir; audit tetikleyicileri aynı isteğin sunucu UTC zamanını transaction bağlamından alır, veritabanında yerel saat dönüşümü yapılmaz. Tenant kapsamlı olaylarda `tenant_id` zorunludur. Global giriş/güvenlik ve tenant oluşturma olaylarında `tenant_id` boş olabilir; bunlar yalnız ayrı platform yetki yolu ve RLS politikasıyla okunur. Personel eylemi `actor_user_id`, platform eylemi `actor_platform_admin_id` ile ilişkilendirilir; ikisi aynı olayda birlikte dolu olamaz. Destek okumaları hedef tenant kimliğiyle audit’e yazılır. Olay kayıtları güncellenemez veya silinemez.

**Tenant veri bütünlüğü:** Tenant tablolarındaki ilişkiler `(tenant_id, id)` bileşik yabancı anahtarlarla kurulur. PostgreSQL RLS her sorguda tenant sınırını uygular; uygulama veritabanı rolü bu sınırı atlayamaz. Boş olmayan normalize VIN tenant içinde tekildir; plaka aranabilir fakat tekil değildir. Değiştirilebilir kayıtlarda `version` çakışma kontrolü vardır; eski sürümle yazma `409 Conflict` döner. Son aktif Tenant Admin’in kaldırılması transaction içinde engellenir.

## 4. Mimari, izinler ve testler

- **Sunucu:** TypeScript, NestJS, TypeORM ve PostgreSQL modüler monoliti. Kimlik/tenant, müşteri–araç, randevu, servis, şablon, medya ve denetim modülleri; domain ve kullanım senaryoları HTTP/ORM’den ayrılır. Migration’lar sürümlüdür.
- **API:** `/api/v1` REST ve OpenAPI sözleşmesi. Flutter istemcileri aynı sözleşmeyi kullanır. Sunucu instance’ları durumsuzdur ve saatleri senkron tutulur. İlk VPS kurulumunda medya ortak harici HDD mount’unda tutulur; medya yalnızca yerel olarak mount edilen diskte tutulur; S3 veya başka bir nesne deposu kullanılmaz.
- **İzin kataloğu:** Resepsiyon ve usta başlangıçta aynı randevu, müşteri, araç kabulü, açık ziyaret, işlem, kontrol listesi, medya ve geçmiş izinlerine sahiptir. Şef ayrıca ziyaret kapatır/iptal eder. Korunan Tenant Admin bütün tenant izinlerine, kapalı kayıt düzeltmesine, kullanıcı/rol/lokasyon/şablon/ayar ve audit yönetimine sahiptir. Tenant admin diğer rolleri değiştirebilir. Platform admin bu rollerin dışındadır.
- **Güvenlik:** Rol adı tek başına yetki vermez; sunucu izin + tenant + lokasyon + kayıt durumu denetler. Platform paketi ayrı dağıtılır; güçlü MFA, süreli ve gerekçeli salt okunur destek oturumu kullanır. İstemcide ekran gizleme güvenlik sınırı değildir. [OWASP yetkilendirme](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).
- **Yedek:** Veritabanı ve medya için şifreli tesis dışı yedek, geri yükleme denemesi ve operasyon belgesi gerekir.

V1 dışında: konuşmayı metne çevirme, çevrimdışı çalışma, web istemcisi, müşteri portalı, stok, fiyat, ödeme, fatura, PDF servis özeti ve iş istasyonu panosu.

Kabul testleri iki tenant arasında erişim engelini; tenant içi lokasyon okuma/yazma sınırlarını; ayrı platform kimliğini; son admin korumasını; rol değişikliğinin hemen etkisini; randevudan tek ziyaret açılmasını; farklı IANA dilimlerindeki iki lokasyonda randevunun doğru UTC ana çevrilmesini, lokasyon gününe göre listeyi ve yaz saati boşluk/çakışmalarını; cihaz saati yanlışken otomatik olay zamanının sunucudan gelmesini; UTC API ve cihazın yerel saatindeki gösterimi; OCR onay/düzeltme/başarısızlık yollarını; kişi/kurum müşteri ve araç ilişkisi geçmişini; işlem bazında aktör/zamanı; eksik madde gerekçeli kapanışı; amendment ve audit bütünlüğünü; eşzamanlı yazma çakışmasını; iki API instance’ından medya erişimini; yedekten geri yüklemeyi ve üç dili kapsar.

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
