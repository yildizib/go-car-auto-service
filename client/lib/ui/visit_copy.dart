import 'package:material_ui/material_ui.dart';

enum VisitCopy {
  visits,
  filter,
  allLocations,
  locationId,
  allStatuses,
  location,
  status,
  from,
  to,
  apply,
  empty,
  previous,
  next,
  back,
  edit,
  save,
  complaint,
  odometer,
  reason,
  customer,
  vehicle,
  created,
  closed,
  handovers,
  appointment,
  previousVisit,
  nextVisit,
  result,
  pendingReason,
  cancellationReason,
  transferReason,
  updated,
  workPending,
  mediaPending,
  timelinePending,
  invalid,
  forbidden,
  expired,
  notFound,
  conflict,
  unavailable,
  unknown,
  reload,
  required,
  open,
  closedStatus,
  canceled,
  openVisit,
  dropoff,
  pickup,
  closeWithPickup,
  cancelVisit,
  pickupName,
  pendingWarning,
  reviewLifecycle,
  confirmClose,
  confirmCancel,
  visitClosed,
  visitCanceled,
  transferVisit,
  sourceLocation,
  destinationLocation,
  transferExplanation,
  dropOffName,
  dropOffPhone,
  confirmTransfer,
  transferComplete,
  transferRequired,
}

const _labels = <VisitCopy, (String, String, String)>{
  VisitCopy.nextVisit: (
    'Next linked visit',
    'Sonraki bağlı kayıt',
    'Siguiente visita vinculada'
  ),
  VisitCopy.transferVisit: (
    'Transfer visit',
    'Servis kaydını aktar',
    'Transferir visita'
  ),
  VisitCopy.sourceLocation: (
    'Source location',
    'Kaynak şube',
    'Sede de origen'
  ),
  VisitCopy.destinationLocation: (
    'Destination location',
    'Hedef şube',
    'Sede de destino'
  ),
  VisitCopy.transferExplanation: (
    'This closes the source visit with pickup and opens a linked visit with drop-off at the destination.',
    'Kaynak kayıt araç teslimiyle kapanır ve hedef şubede araç kabulüyle bağlı bir kayıt açılır.',
    'La visita de origen se cierra con retiro y se abre una visita vinculada con entrega en el destino.'
  ),
  VisitCopy.dropOffName: (
    'Drop-off person’s name',
    'Aracı bırakan kişinin adı',
    'Nombre de quien entrega'
  ),
  VisitCopy.dropOffPhone: (
    'Drop-off person’s phone',
    'Aracı bırakan kişinin telefonu',
    'Teléfono de quien entrega'
  ),
  VisitCopy.confirmTransfer: (
    'Confirm transfer',
    'Aktarımı onayla',
    'Confirmar transferencia'
  ),
  VisitCopy.transferComplete: (
    'Transfer complete.',
    'Aktarım tamamlandı.',
    'Transferencia completada.'
  ),
  VisitCopy.transferRequired: (
    'Choose a destination and check the required transfer fields.',
    'Hedef şubeyi seçin ve zorunlu aktarım alanlarını kontrol edin.',
    'Elige una sede de destino y revisa los campos obligatorios del traslado.'
  ),
  VisitCopy.closeWithPickup: (
    'Close with pickup',
    'Teslim et ve kapat',
    'Cerrar con retiro'
  ),
  VisitCopy.cancelVisit: (
    'Cancel visit',
    'Servis kaydını iptal et',
    'Cancelar visita'
  ),
  VisitCopy.pickupName: (
    'Pickup person’s name',
    'Teslim alan kişinin adı',
    'Nombre de quien retira'
  ),
  VisitCopy.pendingWarning: (
    'If any checklist items are pending, explain why before closing.',
    'Bekleyen kontrol listesi maddeleri varsa kapatmadan önce nedenini açıklayın.',
    'Si quedan elementos pendientes en la lista, explica el motivo antes de cerrar.',
  ),
  VisitCopy.reviewLifecycle: ('Review', 'Gözden geçir', 'Revisar'),
  VisitCopy.confirmClose: (
    'Confirm pickup and close',
    'Teslimi onayla ve kapat',
    'Confirmar retiro y cerrar'
  ),
  VisitCopy.confirmCancel: (
    'Confirm cancellation',
    'İptali onayla',
    'Confirmar cancelación'
  ),
  VisitCopy.visitClosed: (
    'Pickup recorded and visit closed.',
    'Teslim kaydedildi ve servis kaydı kapatıldı.',
    'Retiro registrado y visita cerrada.'
  ),
  VisitCopy.visitCanceled: (
    'Visit canceled.',
    'Servis kaydı iptal edildi.',
    'Visita cancelada.'
  ),
  VisitCopy.visits: ('Visits', 'Servis kayıtları', 'Visitas'),
  VisitCopy.filter: ('Filters', 'Filtreler', 'Filtros'),
  VisitCopy.allLocations: ('All locations', 'Tüm şubeler', 'Todas las sedes'),
  VisitCopy.locationId: (
    'Location ID (optional, overrides selection)',
    'Şube numarası (isteğe bağlı, seçimi geçersiz kılar)',
    'ID de sede (opcional, sustituye la selección)'
  ),
  VisitCopy.allStatuses: ('All statuses', 'Tüm durumlar', 'Todos los estados'),
  VisitCopy.location: ('Visit location', 'Servis şubesi', 'Sede de la visita'),
  VisitCopy.status: ('Status', 'Durum', 'Estado'),
  VisitCopy.from: (
    'Opened from (ISO 8601 with offset, inclusive)',
    'Açılış başlangıcı (ofsetli ISO 8601, dahil)',
    'Apertura desde (ISO 8601 con zona, incluido)'
  ),
  VisitCopy.to: (
    'Opened before (ISO 8601 with offset, exclusive)',
    'Açılış bitişi (ofsetli ISO 8601, hariç)',
    'Apertura antes de (ISO 8601 con zona, excluido)'
  ),
  VisitCopy.apply: ('Apply filters', 'Filtreleri uygula', 'Aplicar filtros'),
  VisitCopy.empty: (
    'No visits found.',
    'Servis kaydı bulunamadı.',
    'No se encontraron visitas.'
  ),
  VisitCopy.previous: ('Previous', 'Önceki', 'Anterior'),
  VisitCopy.next: ('Next', 'Sonraki', 'Siguiente'),
  VisitCopy.back: (
    'Back to visits',
    'Servis kayıtlarına dön',
    'Volver a visitas'
  ),
  VisitCopy.edit: (
    'Edit open visit',
    'Açık kaydı düzenle',
    'Editar visita abierta'
  ),
  VisitCopy.save: ('Save', 'Kaydet', 'Guardar'),
  VisitCopy.complaint: ('Complaint', 'Şikâyet', 'Avería'),
  VisitCopy.odometer: ('Odometer (km)', 'Kilometre', 'Kilometraje (km)'),
  VisitCopy.reason: (
    'Reason odometer unavailable',
    'Kilometrenin alınamama nedeni',
    'Motivo de kilometraje no disponible'
  ),
  VisitCopy.customer: ('Customer', 'Müşteri', 'Cliente'),
  VisitCopy.vehicle: ('Vehicle', 'Araç', 'Vehículo'),
  VisitCopy.created: ('Opened', 'Açılış', 'Apertura'),
  VisitCopy.closed: ('Closed', 'Kapanış', 'Cierre'),
  VisitCopy.handovers: ('Handovers', 'Teslimler', 'Entregas'),
  VisitCopy.appointment: ('Appointment', 'Randevu', 'Cita'),
  VisitCopy.previousVisit: (
    'Previous visit',
    'Önceki servis kaydı',
    'Visita anterior'
  ),
  VisitCopy.result: ('Result summary', 'Sonuç özeti', 'Resumen del resultado'),
  VisitCopy.pendingReason: (
    'Pending items reason',
    'Bekleyen işler nedeni',
    'Motivo de tareas pendientes'
  ),
  VisitCopy.cancellationReason: (
    'Cancellation reason',
    'İptal nedeni',
    'Motivo de cancelación'
  ),
  VisitCopy.transferReason: (
    'Transfer reason',
    'Transfer nedeni',
    'Motivo del traslado'
  ),
  VisitCopy.updated: ('Updated', 'Güncelleme', 'Actualización'),
  VisitCopy.workPending: (
    'Work and operations: not available yet.',
    'İşler ve işlemler: henüz kullanılamıyor.',
    'Trabajos y operaciones: aún no disponibles.'
  ),
  VisitCopy.mediaPending: (
    'Media: not available yet.',
    'Medya: henüz kullanılamıyor.',
    'Archivos: aún no disponibles.'
  ),
  VisitCopy.timelinePending: (
    'Timeline: not available yet.',
    'Zaman çizelgesi: henüz kullanılamıyor.',
    'Cronología: aún no disponible.'
  ),
  VisitCopy.invalid: ('Invalid input.', 'Geçersiz giriş.', 'Datos no válidos.'),
  VisitCopy.forbidden: (
    'Access denied.',
    'Erişim reddedildi.',
    'Acceso denegado.'
  ),
  VisitCopy.expired: (
    'Session expired.',
    'Oturum sona erdi.',
    'Sesión caducada.'
  ),
  VisitCopy.notFound: (
    'Visit not found.',
    'Servis kaydı bulunamadı.',
    'Visita no encontrada.'
  ),
  VisitCopy.conflict: (
    'Visit changed. Reload before editing.',
    'Kayıt değişti. Düzenlemeden önce yeniden yükleyin.',
    'La visita cambió. Recárguela antes de editar.'
  ),
  VisitCopy.unavailable: (
    'Unable to load visits.',
    'Servis kayıtları yüklenemedi.',
    'No se pudieron cargar las visitas.'
  ),
  VisitCopy.unknown: (
    'Save outcome unknown. Reload the visit before editing again.',
    'Kaydetme sonucu bilinmiyor. Yeniden düzenlemeden önce kaydı yükleyin.',
    'Resultado del guardado desconocido. Recargue la visita antes de editar.'
  ),
  VisitCopy.reload: ('Reload visit', 'Kaydı yeniden yükle', 'Recargar visita'),
  VisitCopy.required: (
    'Enter a complaint and either a valid odometer or an unavailable reason.',
    'Şikâyet ve geçerli kilometre ya da alınamama nedeni girin.',
    'Indique una avería y un kilometraje válido o el motivo de su ausencia.'
  ),
  VisitCopy.open: ('Open', 'Açık', 'Abierta'),
  VisitCopy.closedStatus: ('Closed', 'Kapalı', 'Cerrada'),
  VisitCopy.canceled: ('Canceled', 'İptal edildi', 'Cancelada'),
  VisitCopy.openVisit: ('View visit', 'Servis kaydını görüntüle', 'Ver visita'),
  VisitCopy.dropoff: ('Drop-off', 'Teslim alma', 'Recepción'),
  VisitCopy.pickup: ('Pickup', 'Teslim etme', 'Recogida'),
};
String visitCopy(BuildContext context, VisitCopy key) {
  final value = _labels[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}
