import 'package:material_ui/material_ui.dart';

enum IntakeCopy {
  title,
  start,
  requiredFields,
  accessUnavailable,
  visitOpened,
  doNotRetry,
  previewUnavailable,
  reloadAppointment,
  wrongLocation,
  cannotConvert,
  directContinue,
  conversionUnavailable,
  reviewArrival,
  reviewDirect,
  customer,
  vehicle,
  complaint,
  odometerUnavailable,
  odometer,
  dropOff,
  nationalProvided,
  emailProvided,
  confirm,
  back,
  arrival,
  walkIn,
  findCustomer,
  searchCustomers,
  selectedCustomer,
  createCustomer,
  findVehicle,
  searchVehicles,
  selectedVehicle,
  createVehicle,
  odometerKm,
  unavailableReason,
  dropOffName,
  dropOffPhone,
  nationalOptional,
  emailOptional,
  review,
  none,
  identifier,
  invalid,
  notFound,
  sessionExpired,
  forbidden,
  conflict,
  unknownOutcome,
  unavailable,
  capturePlate,
  captureVin,
  captureOdometer,
  captureValue,
  useCapture,
  cameraFallback,
  capturePending,
  retryCapture,
  discardCapture,
  captureMismatch,
  vinAbsent,
}

const _copy = <IntakeCopy, (String, String, String)>{
  IntakeCopy.captureMismatch: (
    'A scanned value or image no longer matches this intake. Review or discard the capture.',
    'Taranan değer veya görsel bu kabulle artık eşleşmiyor. Taramayı kontrol edin veya kaldırın.',
    'Un valor o una imagen escaneados no coinciden con esta recepción. Revisa o descarta la captura.'
  ),
  IntakeCopy.vinAbsent: (
    'No VIN is recorded for this vehicle.',
    'Bu araç için şasi numarası kayıtlı değil.',
    'Este vehículo no tiene un VIN registrado.'
  ),
  IntakeCopy.capturePlate: ('Scan plate', 'Plakayı tara', 'Escanear matrícula'),
  IntakeCopy.captureVin: ('Scan VIN', 'Şasi numarasını tara', 'Escanear VIN'),
  IntakeCopy.captureOdometer: (
    'Scan odometer',
    'Kilometreyi tara',
    'Escanear odómetro'
  ),
  IntakeCopy.captureValue: (
    'Check or correct the value',
    'Değeri kontrol edin veya düzeltin',
    'Comprueba o corrige el valor'
  ),
  IntakeCopy.useCapture: (
    'Use this value',
    'Bu değeri kullan',
    'Usar este valor'
  ),
  IntakeCopy.cameraFallback: (
    'No value was read. Enter it manually.',
    'Değer okunamadı. Elle girin.',
    'No se pudo leer el valor. Escríbelo manualmente.'
  ),
  IntakeCopy.capturePending: (
    'The visit is saved. Capture confirmation is pending.',
    'Ziyaret kaydedildi. Görsel ve değer onayı bekliyor.',
    'La visita se guardó. Falta confirmar la captura.'
  ),
  IntakeCopy.retryCapture: (
    'Retry confirmation',
    'Onayı yeniden dene',
    'Reintentar confirmación'
  ),
  IntakeCopy.discardCapture: (
    'Discard capture',
    'Taramayı kaldır',
    'Descartar captura'
  ),
  IntakeCopy.title: ('Intake', 'Araç kabul', 'Recepción'),
  IntakeCopy.start: (
    'Start intake',
    'Araç kabulünü başlat',
    'Iniciar recepción'
  ),
  IntakeCopy.requiredFields: (
    'Select customer and vehicle, and enter complaint, drop-off contact and odometer or its unavailable reason.',
    'Müşteri ve araç seçin; şikâyet, teslim eden kişi bilgileri ve kilometreyi veya alınamama nedenini girin.',
    'Seleccione cliente y vehículo e indique la avería, los datos de entrega y el kilometraje o el motivo de su ausencia.'
  ),
  IntakeCopy.accessUnavailable: (
    'Intake access unavailable',
    'Araç kabul erişimi kullanılamıyor',
    'Acceso a recepción no disponible'
  ),
  IntakeCopy.visitOpened: (
    'Visit opened',
    'Servis kaydı açıldı',
    'Visita abierta'
  ),
  IntakeCopy.doNotRetry: (
    'Do not retry until the visit and appointment have been checked.',
    'Servis kaydı ve randevu kontrol edilmeden tekrar denemeyin.',
    'No vuelva a intentar hasta comprobar la visita y la cita.'
  ),
  IntakeCopy.previewUnavailable: (
    'Appointment preview unavailable.',
    'Randevu önizlemesi kullanılamıyor.',
    'Vista previa de la cita no disponible.'
  ),
  IntakeCopy.reloadAppointment: (
    'Reload appointment',
    'Randevuyu yeniden yükle',
    'Recargar cita'
  ),
  IntakeCopy.wrongLocation: (
    'This appointment belongs to another location. Direct intake will not change or link the appointment.',
    'Bu randevu başka bir şubeye ait. Doğrudan kabul randevuyu değiştirmez veya bağlamaz.',
    'Esta cita pertenece a otra sede. La recepción directa no modificará ni vinculará la cita.'
  ),
  IntakeCopy.cannotConvert: (
    'This appointment cannot be converted. It will not be changed or linked.',
    'Bu randevu dönüştürülemez. Değiştirilmez veya bağlanmaz.',
    'Esta cita no se puede convertir. No se modificará ni vinculará.'
  ),
  IntakeCopy.directContinue: (
    'Continue as direct intake',
    'Doğrudan kabul ile devam et',
    'Continuar con recepción directa'
  ),
  IntakeCopy.conversionUnavailable: (
    'Appointment conversion access unavailable',
    'Randevu dönüştürme erişimi kullanılamıyor',
    'Acceso a la conversión de citas no disponible'
  ),
  IntakeCopy.reviewArrival: (
    'Review appointment arrival',
    'Randevulu araç kabulünü gözden geçir',
    'Revisar llegada con cita'
  ),
  IntakeCopy.reviewDirect: (
    'Review direct intake',
    'Doğrudan kabulü gözden geçir',
    'Revisar recepción directa'
  ),
  IntakeCopy.customer: ('Customer', 'Müşteri', 'Cliente'),
  IntakeCopy.vehicle: ('Vehicle', 'Araç', 'Vehículo'),
  IntakeCopy.complaint: ('Complaint', 'Şikâyet', 'Avería'),
  IntakeCopy.odometerUnavailable: (
    'Odometer unavailable',
    'Kilometre alınamadı',
    'Kilometraje no disponible'
  ),
  IntakeCopy.odometer: ('Odometer', 'Kilometre', 'Kilometraje'),
  IntakeCopy.dropOff: ('Drop-off', 'Teslim eden', 'Entrega'),
  IntakeCopy.nationalProvided: (
    'National ID provided',
    'Kimlik numarası girildi',
    'Documento de identidad indicado'
  ),
  IntakeCopy.emailProvided: (
    'Email provided',
    'E-posta girildi',
    'Correo electrónico indicado'
  ),
  IntakeCopy.confirm: (
    'Confirm and open visit',
    'Onayla ve servis kaydı aç',
    'Confirmar y abrir visita'
  ),
  IntakeCopy.back: (
    'Back to intake',
    'Araç kabulüne dön',
    'Volver a recepción'
  ),
  IntakeCopy.arrival: (
    'Appointment arrival',
    'Randevulu araç kabulü',
    'Llegada con cita'
  ),
  IntakeCopy.walkIn: (
    'Walk-in / direct intake',
    'Randevusuz / doğrudan kabul',
    'Sin cita / recepción directa'
  ),
  IntakeCopy.findCustomer: ('Find customer', 'Müşteri bul', 'Buscar cliente'),
  IntakeCopy.searchCustomers: (
    'Search customers',
    'Müşteri ara',
    'Buscar clientes'
  ),
  IntakeCopy.selectedCustomer: (
    'Selected customer',
    'Seçilen müşteri',
    'Cliente seleccionado'
  ),
  IntakeCopy.createCustomer: (
    'Create customer, then return and search',
    'Müşteri oluşturun, ardından dönüp arayın',
    'Cree el cliente y después vuelva a buscarlo'
  ),
  IntakeCopy.findVehicle: ('Find vehicle', 'Araç bul', 'Buscar vehículo'),
  IntakeCopy.searchVehicles: (
    'Search vehicles',
    'Araç ara',
    'Buscar vehículos'
  ),
  IntakeCopy.selectedVehicle: (
    'Selected vehicle',
    'Seçilen araç',
    'Vehículo seleccionado'
  ),
  IntakeCopy.createVehicle: (
    'Create vehicle, then return and search',
    'Araç oluşturun, ardından dönüp arayın',
    'Cree el vehículo y después vuelva a buscarlo'
  ),
  IntakeCopy.odometerKm: (
    'Odometer (km)',
    'Kilometre (km)',
    'Kilometraje (km)'
  ),
  IntakeCopy.unavailableReason: (
    'Odometer unavailable reason',
    'Kilometrenin alınamama nedeni',
    'Motivo de ausencia del kilometraje'
  ),
  IntakeCopy.dropOffName: (
    'Drop-off name',
    'Teslim edenin adı',
    'Nombre de quien entrega'
  ),
  IntakeCopy.dropOffPhone: (
    'Drop-off phone',
    'Teslim edenin telefonu',
    'Teléfono de quien entrega'
  ),
  IntakeCopy.nationalOptional: (
    'National ID (optional)',
    'Kimlik numarası (isteğe bağlı)',
    'Documento de identidad (opcional)'
  ),
  IntakeCopy.emailOptional: (
    'Email (optional)',
    'E-posta (isteğe bağlı)',
    'Correo electrónico (opcional)'
  ),
  IntakeCopy.review: (
    'Review intake',
    'Araç kabulünü gözden geçir',
    'Revisar recepción'
  ),
  IntakeCopy.none: ('None', 'Yok', 'Ninguno'),
  IntakeCopy.identifier: ('ID', 'Kimlik', 'ID'),
  IntakeCopy.invalid: (
    'Check the intake details.',
    'Araç kabul bilgilerini kontrol edin.',
    'Compruebe los datos de recepción.'
  ),
  IntakeCopy.notFound: (
    'Customer, vehicle or appointment no longer available. Check the selection.',
    'Müşteri, araç veya randevu artık kullanılamıyor. Seçimi kontrol edin.',
    'El cliente, vehículo o cita ya no está disponible. Compruebe la selección.'
  ),
  IntakeCopy.sessionExpired: (
    'Session expired.',
    'Oturumun süresi doldu.',
    'La sesión ha caducado.'
  ),
  IntakeCopy.forbidden: (
    'Access forbidden.',
    'Erişim yasak.',
    'Acceso denegado.'
  ),
  IntakeCopy.conflict: (
    'Intake conflicts with current records. Reconcile before starting again.',
    'Araç kabulü mevcut kayıtlarla çelişiyor. Yeniden başlamadan önce kayıtları kontrol edin.',
    'La recepción entra en conflicto con los registros actuales. Compruébelos antes de empezar de nuevo.'
  ),
  IntakeCopy.unknownOutcome: (
    'The outcome is unknown. Check records before starting another intake.',
    'Sonuç bilinmiyor. Başka bir kabul başlatmadan önce kayıtları kontrol edin.',
    'Se desconoce el resultado. Compruebe los registros antes de iniciar otra recepción.'
  ),
  IntakeCopy.unavailable: (
    'Unable to load intake data.',
    'Araç kabul bilgileri yüklenemedi.',
    'No se pudieron cargar los datos de recepción.'
  ),
};

String intakeCopy(BuildContext context, IntakeCopy key) {
  final value = _copy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}
