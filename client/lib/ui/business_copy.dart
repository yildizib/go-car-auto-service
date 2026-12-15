import 'package:material_ui/material_ui.dart';

enum CustomerCopy {
  customers,
  searchNamePhone,
  search,
  newCustomer,
  previous,
  next,
  page,
  editCustomer,
  contacts,
  primary,
  addContact,
  person,
  organization,
  firstNameRequired,
  lastNameRequired,
  organizationNameRequired,
  phoneRequired,
  phone,
  email,
  nationalIdOptional,
  taxIdOptional,
  primaryNameRequired,
  primaryPhoneRequired,
  checkMatches,
  possibleMatches,
  save,
  contact,
  nameRequired,
  primaryContact,
  cancel,
  requiredFields,
  contextRequired,
  forbidden,
  conflict,
  sessionExpired,
  unavailable,
  customerStatus,
  customerType,
}

const _customerCopy = <CustomerCopy, (String, String, String)>{
  CustomerCopy.customers: ('Customers', 'Müşteriler', 'Clientes'),
  CustomerCopy.searchNamePhone: (
    'Search name or phone',
    'Ad veya telefon ara',
    'Buscar por nombre o teléfono'
  ),
  CustomerCopy.search: ('Search', 'Ara', 'Buscar'),
  CustomerCopy.newCustomer: ('New customer', 'Yeni müşteri', 'Nuevo cliente'),
  CustomerCopy.previous: ('Previous', 'Önceki', 'Anterior'),
  CustomerCopy.next: ('Next', 'Sonraki', 'Siguiente'),
  CustomerCopy.page: ('Page', 'Sayfa', 'Página'),
  CustomerCopy.editCustomer: (
    'Edit customer',
    'Müşteriyi düzenle',
    'Editar cliente'
  ),
  CustomerCopy.contacts: ('Contacts', 'İlgili kişiler', 'Contactos'),
  CustomerCopy.primary: ('Primary', 'Birincil', 'Principal'),
  CustomerCopy.addContact: (
    'Add contact',
    'İlgili kişi ekle',
    'Añadir contacto'
  ),
  CustomerCopy.person: ('Person', 'Kişi', 'Persona'),
  CustomerCopy.organization: ('Organization', 'Kuruluş', 'Organización'),
  CustomerCopy.firstNameRequired: ('First name *', 'Ad *', 'Nombre *'),
  CustomerCopy.lastNameRequired: ('Last name *', 'Soyad *', 'Apellidos *'),
  CustomerCopy.organizationNameRequired: (
    'Organization name *',
    'Kuruluş adı *',
    'Nombre de la organización *'
  ),
  CustomerCopy.phoneRequired: ('Phone *', 'Telefon *', 'Teléfono *'),
  CustomerCopy.phone: ('Phone', 'Telefon', 'Teléfono'),
  CustomerCopy.email: ('Email', 'E-posta', 'Correo electrónico'),
  CustomerCopy.nationalIdOptional: (
    'National ID (optional)',
    'Kimlik numarası (isteğe bağlı)',
    'Documento de identidad (opcional)'
  ),
  CustomerCopy.taxIdOptional: (
    'Tax ID (optional)',
    'Vergi numarası (isteğe bağlı)',
    'Identificación fiscal (opcional)'
  ),
  CustomerCopy.primaryNameRequired: (
    'Primary contact name *',
    'Birincil ilgili kişi adı *',
    'Nombre del contacto principal *'
  ),
  CustomerCopy.primaryPhoneRequired: (
    'Primary contact phone *',
    'Birincil ilgili kişi telefonu *',
    'Teléfono del contacto principal *'
  ),
  CustomerCopy.checkMatches: (
    'Check possible matches',
    'Olası eşleşmeleri kontrol et',
    'Comprobar posibles coincidencias'
  ),
  CustomerCopy.possibleMatches: (
    'Possible matches — no records are merged',
    'Olası eşleşmeler — kayıtlar birleştirilmez',
    'Posibles coincidencias: no se fusionan registros'
  ),
  CustomerCopy.save: ('Save', 'Kaydet', 'Guardar'),
  CustomerCopy.contact: ('Contact', 'İlgili kişi', 'Contacto'),
  CustomerCopy.nameRequired: ('Name *', 'Ad *', 'Nombre *'),
  CustomerCopy.primaryContact: (
    'Primary contact',
    'Birincil ilgili kişi',
    'Contacto principal'
  ),
  CustomerCopy.cancel: ('Cancel', 'İptal', 'Cancelar'),
  CustomerCopy.requiredFields: (
    'Complete the required fields',
    'Zorunlu alanları doldurun',
    'Complete los campos obligatorios'
  ),
  CustomerCopy.contextRequired: (
    'Select a tenant and location',
    'İşletme ve şube seçin',
    'Seleccione una empresa y una sede'
  ),
  CustomerCopy.forbidden: (
    'Access forbidden',
    'Erişim yasak',
    'Acceso denegado'
  ),
  CustomerCopy.conflict: (
    'This record changed. Reload and try again.',
    'Bu kayıt değişti. Yeniden yükleyip tekrar deneyin.',
    'Este registro cambió. Recárguelo e inténtelo de nuevo.'
  ),
  CustomerCopy.sessionExpired: (
    'Session expired',
    'Oturumun süresi doldu',
    'La sesión ha caducado'
  ),
  CustomerCopy.unavailable: (
    'Unable to save or load customer',
    'Müşteri kaydedilemedi veya yüklenemedi',
    'No se pudo guardar o cargar el cliente'
  ),
  CustomerCopy.customerStatus: (
    'Customer status',
    'Müşteri durumu',
    'Estado del cliente'
  ),
  CustomerCopy.customerType: (
    'Customer type',
    'Müşteri türü',
    'Tipo de cliente'
  ),
};

String customerCopy(BuildContext context, CustomerCopy key) {
  final value = _customerCopy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}

enum VehicleCopy {
  vehicles,
  searchCustomers,
  findCustomers,
  customer,
  selectedCustomer,
  searchPlateVin,
  search,
  newVehicle,
  noVin,
  noVehicles,
  previous,
  next,
  noSelection,
  notProvided,
  country,
  status,
  delivered,
  edit,
  changeCustomer,
  confirmCustomer,
  cancelCustomer,
  history,
  current,
  present,
  reload,
  back,
  plate,
  plateCountry,
  vin,
  vinWarning,
  make,
  model,
  findMatches,
  matches,
  primaryCustomer,
  save,
  cancel,
  changeContext,
  signOut,
  reloadWarning,
  reloadVehicle,
  invalidAmendment,
  unknownAmendmentOutcome,
  requiredFields,
  vehicleStatus,
  contextRequired,
  forbidden,
  conflict,
  sessionExpired,
  unavailable,
  customerForbidden,
  customersUnavailable,
  confirmCustomerPrefix,
  confirmCustomerSuffix,
}

const _vehicleCopy = <VehicleCopy, (String, String, String)>{
  VehicleCopy.vehicles: ('Vehicles', 'Araçlar', 'Vehículos'),
  VehicleCopy.searchCustomers: (
    'Search customers',
    'Müşteri ara',
    'Buscar clientes'
  ),
  VehicleCopy.findCustomers: (
    'Find customers',
    'Müşteri bul',
    'Buscar clientes'
  ),
  VehicleCopy.customer: ('Customer', 'Müşteri', 'Cliente'),
  VehicleCopy.selectedCustomer: (
    'Selected customer',
    'Seçilen müşteri',
    'Cliente seleccionado'
  ),
  VehicleCopy.searchPlateVin: (
    'Search plate or VIN',
    'Plaka veya VIN ara',
    'Buscar matrícula o VIN'
  ),
  VehicleCopy.search: ('Search', 'Ara', 'Buscar'),
  VehicleCopy.newVehicle: ('New vehicle', 'Yeni araç', 'Nuevo vehículo'),
  VehicleCopy.noVin: ('No VIN', 'VIN yok', 'Sin VIN'),
  VehicleCopy.noVehicles: (
    'No vehicles found',
    'Araç bulunamadı',
    'No se encontraron vehículos'
  ),
  VehicleCopy.previous: ('Previous', 'Önceki', 'Anterior'),
  VehicleCopy.next: ('Next', 'Sonraki', 'Siguiente'),
  VehicleCopy.noSelection: (
    'No vehicle selected',
    'Araç seçilmedi',
    'No hay vehículo seleccionado'
  ),
  VehicleCopy.notProvided: ('Not provided', 'Belirtilmedi', 'No indicado'),
  VehicleCopy.country: ('Country', 'Ülke', 'País'),
  VehicleCopy.status: ('Status', 'Durum', 'Estado'),
  VehicleCopy.delivered: (
    'Delivered: changes require an amendment.',
    'Teslim edildi: değişiklikler için düzeltme gerekir.',
    'Entregado: los cambios requieren una rectificación.'
  ),
  VehicleCopy.edit: ('Edit vehicle', 'Aracı düzenle', 'Editar vehículo'),
  VehicleCopy.changeCustomer: (
    'Change customer',
    'Müşteriyi değiştir',
    'Cambiar cliente'
  ),
  VehicleCopy.confirmCustomer: (
    'Confirm customer change',
    'Müşteri değişikliğini onayla',
    'Confirmar cambio de cliente'
  ),
  VehicleCopy.cancelCustomer: (
    'Cancel customer change',
    'Müşteri değişikliğini iptal et',
    'Cancelar cambio de cliente'
  ),
  VehicleCopy.history: (
    'Customer association history',
    'Müşteri ilişki geçmişi',
    'Historial de asociaciones de clientes'
  ),
  VehicleCopy.current: ('current', 'mevcut', 'actual'),
  VehicleCopy.present: ('present', 'şimdi', 'actualidad'),
  VehicleCopy.reload: ('Reload', 'Yeniden yükle', 'Recargar'),
  VehicleCopy.back: ('Back to vehicles', 'Araçlara dön', 'Volver a vehículos'),
  VehicleCopy.plate: (
    'Plate (free text)',
    'Plaka (serbest metin)',
    'Matrícula (texto libre)'
  ),
  VehicleCopy.plateCountry: (
    'Plate country (optional)',
    'Plaka ülkesi (isteğe bağlı)',
    'País de matrícula (opcional)'
  ),
  VehicleCopy.vin: ('VIN (optional)', 'VIN (isteğe bağlı)', 'VIN (opcional)'),
  VehicleCopy.vinWarning: (
    'Warning: without a VIN, identifying duplicate vehicles is less reliable.',
    'Uyarı: VIN olmadan yinelenen araçları belirlemek daha az güvenilirdir.',
    'Aviso: sin VIN es menos fiable identificar vehículos duplicados.'
  ),
  VehicleCopy.make: (
    'Make (optional)',
    'Marka (isteğe bağlı)',
    'Marca (opcional)'
  ),
  VehicleCopy.model: (
    'Model (optional)',
    'Model (isteğe bağlı)',
    'Modelo (opcional)'
  ),
  VehicleCopy.findMatches: (
    'Find possible matches',
    'Olası eşleşmeleri bul',
    'Buscar posibles coincidencias'
  ),
  VehicleCopy.matches: (
    'Possible matches (records are not merged)',
    'Olası eşleşmeler (kayıtlar birleştirilmez)',
    'Posibles coincidencias (no se fusionan registros)'
  ),
  VehicleCopy.primaryCustomer: (
    'Select primary customer',
    'Birincil müşteriyi seçin',
    'Seleccione el cliente principal'
  ),
  VehicleCopy.save: ('Save vehicle', 'Aracı kaydet', 'Guardar vehículo'),
  VehicleCopy.cancel: ('Cancel', 'İptal', 'Cancelar'),
  VehicleCopy.changeContext: (
    'Change tenant or location',
    'İşletme veya şube değiştir',
    'Cambiar empresa o sede'
  ),
  VehicleCopy.signOut: ('Sign out', 'Çıkış yap', 'Cerrar sesión'),
  VehicleCopy.reloadWarning: (
    'Reload vehicle details before making changes.',
    'Değişiklik yapmadan önce araç bilgilerini yeniden yükleyin.',
    'Recargue los datos del vehículo antes de modificarlos.'
  ),
  VehicleCopy.invalidAmendment: (
    'Check the changed vehicle values and amendment reason.',
    'Değiştirilen araç bilgilerini ve düzeltme gerekçesini kontrol edin.',
    'Revisa los datos del vehículo y el motivo del cambio.'
  ),
  VehicleCopy.unknownAmendmentOutcome: (
    'Amendment result could not be confirmed. Reload before retrying.',
    'Düzeltme sonucu doğrulanamadı. Tekrar denemeden önce kaydı yenileyin.',
    'No se pudo confirmar el cambio. Recarga antes de reintentar.'
  ),
  VehicleCopy.reloadVehicle: (
    'Reload vehicle',
    'Aracı yeniden yükle',
    'Recargar vehículo'
  ),
  VehicleCopy.requiredFields: (
    'Enter a plate and select a customer',
    'Plaka girin ve müşteri seçin',
    'Introduzca una matrícula y seleccione un cliente'
  ),
  VehicleCopy.vehicleStatus: (
    'Vehicle status',
    'Araç durumu',
    'Estado del vehículo'
  ),
  VehicleCopy.contextRequired: (
    'Select a tenant and location',
    'İşletme ve şube seçin',
    'Seleccione una empresa y una sede'
  ),
  VehicleCopy.forbidden: (
    'Access forbidden',
    'Erişim yasak',
    'Acceso denegado'
  ),
  VehicleCopy.conflict: (
    'Conflict: the record may have changed, the VIN may be in use, or delivery may lock changes. Reload and try again.',
    'Çakışma: kayıt değişmiş, VIN kullanılıyor veya teslim değişiklikleri kilitlemiş olabilir. Yeniden yükleyip tekrar deneyin.',
    'Conflicto: el registro cambió, el VIN está en uso o la entrega bloquea cambios. Recargue e inténtelo de nuevo.'
  ),
  VehicleCopy.sessionExpired: (
    'Session expired',
    'Oturumun süresi doldu',
    'La sesión ha caducado'
  ),
  VehicleCopy.unavailable: (
    'Unable to save or load vehicle',
    'Araç kaydedilemedi veya yüklenemedi',
    'No se pudo guardar o cargar el vehículo'
  ),
  VehicleCopy.customerForbidden: (
    'Customer access forbidden',
    'Müşteri erişimi yasak',
    'Acceso a clientes denegado'
  ),
  VehicleCopy.customersUnavailable: (
    'Unable to load customers',
    'Müşteriler yüklenemedi',
    'No se pudieron cargar los clientes'
  ),
  VehicleCopy.confirmCustomerPrefix: (
    'Confirm changing the primary customer to ',
    'Birincil müşteriyi ',
    '¿Confirmar el cambio del cliente principal a '
  ),
  VehicleCopy.confirmCustomerSuffix: (
    '?',
    ' olarak değiştirmeyi onaylıyor musunuz?',
    '?'
  ),
};

String vehicleCopy(BuildContext context, VehicleCopy key) {
  final value = _vehicleCopy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}

enum AppointmentCopy {
  appointments,
  filter,
  allLocations,
  locationFilter,
  from,
  to,
  apply,
  create,
  empty,
  previous,
  next,
  location,
  noSelection,
  scheduledLocally,
  status,
  plate,
  notProvided,
  customer,
  vehicle,
  notLinked,
  edit,
  cancel,
  confirmQuestion,
  confirm,
  keep,
  reload,
  back,
  contactName,
  phone,
  reason,
  plateOptional,
  scheduled,
  offsetHelp,
  localTime,
  findCustomer,
  searchCustomers,
  clearCustomer,
  findVehicle,
  searchVehicles,
  clearVehicle,
  save,
  cancelEdit,
  changeContext,
  signOut,
  accessUnavailable,
  reloadWarning,
  reloadAppointment,
  changesForbidden,
  requiredFields,
  contextRequired,
  sessionExpired,
  forbidden,
  conflict,
  invalid,
  unavailable,
}

const _appointmentCopy = <AppointmentCopy, (String, String, String)>{
  AppointmentCopy.appointments: ('Appointments', 'Randevular', 'Citas'),
  AppointmentCopy.filter: (
    'Filter appointments',
    'Randevuları filtrele',
    'Filtrar citas'
  ),
  AppointmentCopy.allLocations: (
    'All locations',
    'Tüm şubeler',
    'Todas las sedes'
  ),
  AppointmentCopy.locationFilter: (
    'Filter by location',
    'Şubeye göre filtrele',
    'Filtrar por sede'
  ),
  AppointmentCopy.from: (
    'From (ISO timestamp with offset, inclusive)',
    'Başlangıç (UTC farkı ile ISO zamanı, dahil)',
    'Desde (fecha ISO con desplazamiento, incluida)'
  ),
  AppointmentCopy.to: (
    'To (ISO timestamp with offset, exclusive)',
    'Bitiş (UTC farkı ile ISO zamanı, hariç)',
    'Hasta (fecha ISO con desplazamiento, excluida)'
  ),
  AppointmentCopy.apply: (
    'Apply filters',
    'Filtreleri uygula',
    'Aplicar filtros'
  ),
  AppointmentCopy.create: ('New appointment', 'Yeni randevu', 'Nueva cita'),
  AppointmentCopy.empty: (
    'No appointments found',
    'Randevu bulunamadı',
    'No se encontraron citas'
  ),
  AppointmentCopy.previous: ('Previous', 'Önceki', 'Anterior'),
  AppointmentCopy.next: ('Next', 'Sonraki', 'Siguiente'),
  AppointmentCopy.location: ('Location', 'Şube', 'Sede'),
  AppointmentCopy.noSelection: (
    'No appointment selected',
    'Randevu seçilmedi',
    'No hay cita seleccionada'
  ),
  AppointmentCopy.scheduledLocally: (
    'Scheduled locally',
    'Yerel randevu zamanı',
    'Hora local programada'
  ),
  AppointmentCopy.status: ('Status', 'Durum', 'Estado'),
  AppointmentCopy.plate: ('Plate', 'Plaka', 'Matrícula'),
  AppointmentCopy.notProvided: ('Not provided', 'Belirtilmedi', 'No indicado'),
  AppointmentCopy.customer: ('Customer', 'Müşteri', 'Cliente'),
  AppointmentCopy.vehicle: ('Vehicle', 'Araç', 'Vehículo'),
  AppointmentCopy.notLinked: ('Not linked', 'Bağlı değil', 'Sin vincular'),
  AppointmentCopy.edit: (
    'Edit appointment',
    'Randevuyu düzenle',
    'Editar cita'
  ),
  AppointmentCopy.cancel: (
    'Cancel appointment',
    'Randevuyu iptal et',
    'Cancelar cita'
  ),
  AppointmentCopy.confirmQuestion: (
    'Confirm cancellation? The appointment will not be deleted.',
    'İptali onaylıyor musunuz? Randevu silinmeyecek.',
    '¿Confirmar la cancelación? La cita no se eliminará.'
  ),
  AppointmentCopy.confirm: (
    'Confirm cancellation',
    'İptali onayla',
    'Confirmar cancelación'
  ),
  AppointmentCopy.keep: ('Keep appointment', 'Randevuyu koru', 'Mantener cita'),
  AppointmentCopy.reload: ('Reload', 'Yeniden yükle', 'Recargar'),
  AppointmentCopy.back: (
    'Back to appointments',
    'Randevulara dön',
    'Volver a citas'
  ),
  AppointmentCopy.contactName: (
    'Contact name',
    'İlgili kişi adı',
    'Nombre de contacto'
  ),
  AppointmentCopy.phone: ('Phone', 'Telefon', 'Teléfono'),
  AppointmentCopy.reason: ('Reason', 'Neden', 'Motivo'),
  AppointmentCopy.plateOptional: (
    'Plate (optional)',
    'Plaka (isteğe bağlı)',
    'Matrícula (opcional)'
  ),
  AppointmentCopy.scheduled: (
    'Scheduled time (e.g. 2026-11-26T11:30:00+03:00)',
    'Randevu zamanı (ör. 2026-11-26T11:30:00+03:00)',
    'Hora programada (ej. 2026-11-26T11:30:00+03:00)'
  ),
  AppointmentCopy.offsetHelp: (
    'Enter a time with seconds and an explicit UTC offset or Z.',
    'Saniye ve açık UTC farkı veya Z içeren bir zaman girin.',
    'Introduzca una hora con segundos y desplazamiento UTC explícito o Z.'
  ),
  AppointmentCopy.localTime: ('Local time', 'Yerel saat', 'Hora local'),
  AppointmentCopy.findCustomer: (
    'Find customer (optional)',
    'Müşteri bul (isteğe bağlı)',
    'Buscar cliente (opcional)'
  ),
  AppointmentCopy.searchCustomers: (
    'Search customers',
    'Müşteri ara',
    'Buscar clientes'
  ),
  AppointmentCopy.clearCustomer: (
    'Clear customer',
    'Müşteriyi temizle',
    'Quitar cliente'
  ),
  AppointmentCopy.findVehicle: (
    'Find vehicle (optional)',
    'Araç bul (isteğe bağlı)',
    'Buscar vehículo (opcional)'
  ),
  AppointmentCopy.searchVehicles: (
    'Search vehicles',
    'Araç ara',
    'Buscar vehículos'
  ),
  AppointmentCopy.clearVehicle: (
    'Clear vehicle',
    'Aracı temizle',
    'Quitar vehículo'
  ),
  AppointmentCopy.save: (
    'Save appointment',
    'Randevuyu kaydet',
    'Guardar cita'
  ),
  AppointmentCopy.cancelEdit: (
    'Cancel editing',
    'Düzenlemeyi iptal et',
    'Cancelar edición'
  ),
  AppointmentCopy.changeContext: (
    'Change tenant or location',
    'İşletme veya şube değiştir',
    'Cambiar empresa o sede'
  ),
  AppointmentCopy.signOut: ('Sign out', 'Çıkış yap', 'Cerrar sesión'),
  AppointmentCopy.accessUnavailable: (
    'Appointment access unavailable',
    'Randevu erişimi kullanılamıyor',
    'Acceso a citas no disponible'
  ),
  AppointmentCopy.reloadWarning: (
    'Reload appointment before making changes.',
    'Değişiklik yapmadan önce randevuyu yeniden yükleyin.',
    'Recargue la cita antes de modificarla.'
  ),
  AppointmentCopy.reloadAppointment: (
    'Reload appointment',
    'Randevuyu yeniden yükle',
    'Recargar cita'
  ),
  AppointmentCopy.changesForbidden: (
    'Appointment changes are not permitted',
    'Randevu değişikliklerine izin verilmiyor',
    'No se permiten cambios en citas'
  ),
  AppointmentCopy.requiredFields: (
    'Enter required fields and an offset-bearing time with seconds',
    'Zorunlu alanları ve saniye ile UTC farkı içeren zamanı girin',
    'Complete los campos y una hora con segundos y desplazamiento UTC'
  ),
  AppointmentCopy.contextRequired: (
    'Select a tenant and location',
    'İşletme ve şube seçin',
    'Seleccione una empresa y una sede'
  ),
  AppointmentCopy.sessionExpired: (
    'Session expired',
    'Oturumun süresi doldu',
    'La sesión ha caducado'
  ),
  AppointmentCopy.forbidden: (
    'Access forbidden',
    'Erişim yasak',
    'Acceso denegado'
  ),
  AppointmentCopy.conflict: (
    'Appointment changed or is no longer scheduled. Reload before retrying.',
    'Randevu değişti veya artık planlı değil. Tekrar denemeden önce yeniden yükleyin.',
    'La cita cambió o ya no está programada. Recargue antes de reintentar.'
  ),
  AppointmentCopy.invalid: (
    'Invalid appointment or date filter',
    'Geçersiz randevu veya tarih filtresi',
    'Cita o filtro de fecha no válido'
  ),
  AppointmentCopy.unavailable: (
    'Unable to save or load appointments',
    'Randevular kaydedilemedi veya yüklenemedi',
    'No se pudieron guardar o cargar las citas'
  ),
};

String appointmentCopy(BuildContext context, AppointmentCopy key) {
  final value = _appointmentCopy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}

/// Fixed business status labels; API values and staff-entered text stay intact.
enum BusinessStatus { active, inactive, scheduled, cancelled, converted }

const _statusCopy = <BusinessStatus, List<String>>{
  BusinessStatus.active: ['Active', 'Aktif', 'Activo'],
  BusinessStatus.inactive: ['Inactive', 'Pasif', 'Inactivo'],
  BusinessStatus.scheduled: ['Scheduled', 'Planlandı', 'Programada'],
  BusinessStatus.cancelled: ['Cancelled', 'İptal edildi', 'Cancelada'],
  BusinessStatus.converted: [
    'Converted',
    'Ziyarete dönüştürüldü',
    'Convertida'
  ],
};

String businessStatus(BuildContext context, String wireValue) {
  final key = switch (wireValue) {
    'active' => BusinessStatus.active,
    'inactive' => BusinessStatus.inactive,
    'scheduled' => BusinessStatus.scheduled,
    'canceled' || 'cancelled' => BusinessStatus.cancelled,
    'converted' => BusinessStatus.converted,
    _ => null,
  };
  if (key == null) return wireValue;
  final language = Localizations.localeOf(context).languageCode;
  return _statusCopy[key]![language == 'tr'
      ? 1
      : language == 'es'
          ? 2
          : 0];
}
