import 'package:material_ui/material_ui.dart';

/// Presentation of audit labels and canonical event codes. Audit payloads,
/// names, reasons and filter values retain their original contents.
const _labels = <String, (String, String, String)>{
  'title': (
    'Audit inspection',
    'Denetim incelemesi',
    'Inspección de auditoría'
  ),
  'back': (
    'Back to audit list',
    'Denetim listesine dön',
    'Volver a la lista de auditoría'
  ),
  'filters': ('Filters', 'Filtreler', 'Filtros'),
  'apply': ('Apply filters', 'Filtreleri uygula', 'Aplicar filtros'),
  'empty': (
    'No audit events.',
    'Denetim kaydı yok.',
    'No hay eventos de auditoría.'
  ),
  'previous': ('Previous', 'Önceki', 'Anterior'),
  'next': ('Next', 'Sonraki', 'Siguiente'),
  'id': ('Event ID', 'Olay kimliği', 'ID del evento'),
  'actorId': ('Actor ID', 'İşlemi yapanın kimliği', 'ID del actor'),
  'actorName': ('Actor', 'İşlemi yapan', 'Actor'),
  'actorNameSnapshot': (
    'Actor at event time',
    'Olay anındaki kişi',
    'Actor en el momento del evento'
  ),
  'createdBy': ('Actor ID', 'İşlemi yapanın kimliği', 'ID del actor'),
  'createdAt': ('Event time', 'Olay zamanı', 'Hora del evento'),
  'from': (
    'From (ISO offset)',
    'Başlangıç (ISO saat farkı)',
    'Desde (ISO con desfase)'
  ),
  'to': (
    'To (ISO offset)',
    'Bitiş (ISO saat farkı)',
    'Hasta (ISO con desfase)'
  ),
  'tenantId': ('Tenant ID', 'İşletme kimliği', 'ID de empresa'),
  'locationId': ('Location ID', 'Şube kimliği', 'ID de sede'),
  'visitId': ('Visit ID', 'Servis ziyareti kimliği', 'ID de visita'),
  'supportSessionId': (
    'Support session ID',
    'Destek oturumu kimliği',
    'ID de sesión de soporte'
  ),
  'subjectType': ('Subject type', 'Kayıt türü', 'Tipo de registro'),
  'subjectId': ('Subject ID', 'Kayıt kimliği', 'ID de registro'),
  'action': ('Action', 'İşlem', 'Acción'),
  'reason': ('Reason', 'Neden', 'Motivo'),
  'before': (
    'Before (status or name)',
    'Önceki (durum veya ad)',
    'Antes (estado o nombre)'
  ),
  'after': (
    'After (status or name)',
    'Sonraki (durum veya ad)',
    'Después (estado o nombre)'
  ),
  'beforeData': ('Before', 'Önceki değerler', 'Valores anteriores'),
  'afterData': ('After', 'Sonraki değerler', 'Valores posteriores'),
  'requestId': ('Request ID', 'İstek kimliği', 'ID de solicitud'),
  'forbidden': ('Access forbidden.', 'Erişim yasak.', 'Acceso denegado.'),
  'failure': ('Request failed', 'İstek başarısız', 'Error de solicitud'),
  'unavailable': (
    'Unable to load audit events.',
    'Denetim kayıtları yüklenemedi.',
    'No se pudieron cargar los eventos.'
  ),
};

const _subjects = <String, (String, String, String)>{
  'tenant': ('Tenant', 'İşletme', 'Empresa'),
  'location': ('Location', 'Şube', 'Sede'),
  'customer': ('Customer', 'Müşteri', 'Cliente'),
  'customer_contact': (
    'Customer contact',
    'Müşteri irtibat kişisi',
    'Contacto del cliente'
  ),
  'vehicle': ('Vehicle', 'Araç', 'Vehículo'),
  'vehicle_customer': (
    'Vehicle customer',
    'Araç müşterisi',
    'Cliente del vehículo'
  ),
  'vehicle_customer_association': (
    'Vehicle customer association',
    'Araç-müşteri ilişkisi',
    'Asociación de vehículo y cliente'
  ),
  'appointment': ('Appointment', 'Randevu', 'Cita'),
  'service_visit': ('Service visit', 'Servis ziyareti', 'Visita de servicio'),
  'visit_handover': ('Handover', 'Teslim kaydı', 'Entrega'),
  'checklist_template': (
    'Maintenance template',
    'Bakım şablonu',
    'Plantilla de mantenimiento'
  ),
  'template_revision': (
    'Template revision',
    'Şablon revizyonu',
    'Revisión de plantilla'
  ),
  'template_item': ('Template item', 'Şablon maddesi', 'Elemento de plantilla'),
  'role': ('Role', 'Rol', 'Rol'),
  'tenant_role': ('Role', 'Rol', 'Rol'),
  'role_permission': ('Role permission', 'Rol izni', 'Permiso del rol'),
  'app_user': ('User', 'Kullanıcı', 'Usuario'),
  'user': ('User', 'Kullanıcı', 'Usuario'),
  'tenant_membership': ('Membership', 'Üyelik', 'Membresía'),
  'membership_role': ('Role assignment', 'Rol ataması', 'Asignación de rol'),
  'membership_location': (
    'Location assignment',
    'Şube ataması',
    'Asignación de sede'
  ),
  'support_session': ('Support session', 'Destek oturumu', 'Sesión de soporte'),
  'platform_admin': (
    'Platform administrator',
    'Platform yöneticisi',
    'Administrador de plataforma'
  ),
  'platform_session': (
    'Platform session',
    'Platform oturumu',
    'Sesión de plataforma'
  ),
  'media_asset': ('Media asset', 'Medya dosyası', 'Archivo multimedia'),
  'service_operation': (
    'Service operation',
    'Servis işlemi',
    'Operación de servicio'
  ),
  'operation_checklist_item': (
    'Checklist item',
    'Kontrol maddesi',
    'Elemento de lista de control'
  ),
  'operation_part': ('Replaced part', 'Değiştirilen parça', 'Pieza sustituida'),
  'visit_media': (
    'Visit media',
    'Servis ziyareti medyası',
    'Multimedia de visita'
  ),
  'intake_capture': (
    'Intake capture',
    'Araç kabulü görüntüsü',
    'Captura de recepción'
  ),
  'permission_definition': ('Permission', 'Yetki', 'Permiso'),
  'actor': ('Actor', 'İşlemi yapan', 'Actor'),
  'auth_session': ('Staff session', 'Personel oturumu', 'Sesión del personal'),
  'platform_mfa_challenge': (
    'Platform authentication challenge',
    'Platform doğrulama isteği',
    'Desafío de autenticación de plataforma'
  ),
  'platform_auth_rate_limit': (
    'Attempt limit',
    'Deneme sınırı',
    'Límite de intentos'
  ),
};

const _verbs = <String, (String, String, String)>{
  'insert': ('Create', 'Oluşturma', 'Creación'),
  'create': ('Create', 'Oluşturma', 'Creación'),
  'update': ('Update', 'Güncelleme', 'Actualización'),
  'delete': ('Delete', 'Silme', 'Eliminación'),
  'restore': ('Restore', 'Geri yükleme', 'Restauración'),
  'cancel': ('Cancel', 'İptal', 'Cancelación'),
  'associate': ('Associate', 'İlişkilendirme', 'Asociación'),
  'grant': ('Grant', 'Yetki verme', 'Concesión'),
  'revoke': ('Revoke', 'Yetki kaldırma', 'Revocación'),
  'publish': ('Publish', 'Yayımlama', 'Publicación'),
  'settings': ('Settings', 'Ayarlar', 'Configuración'),
  'open': ('Open', 'Açma', 'Apertura'),
  'end': ('End', 'Sonlandırma', 'Finalización'),
  'read': ('Read', 'Okuma', 'Lectura'),
  'add': ('Add', 'Ekleme', 'Adición'),
  'assign': ('Assign', 'Atama', 'Asignación'),
  'regrant': ('Grant again', 'Yeniden yetki verme', 'Nueva concesión'),
  'provision': ('Provision', 'Kurulum', 'Aprovisionamiento'),
  'reset': ('Reset', 'Sıfırlama', 'Restablecimiento'),
  'success': ('Success', 'Başarılı', 'Éxito'),
  'failure': ('Failure', 'Başarısız', 'Fallo'),
  'bootstrap': ('Initial setup', 'İlk kurulum', 'Configuración inicial'),
  'rotate': ('Rotate', 'Yenileme', 'Rotación'),
  'rate_limit': ('Rate limit', 'Deneme sınırı', 'Límite de intentos'),
  'update_open': (
    'Update open record',
    'Açık kaydı güncelleme',
    'Actualización de registro abierto'
  ),
  'amend_delivered': (
    'Amend delivered record',
    'Teslim edilmiş kaydı düzeltme',
    'Rectificación de registro entregado'
  ),
  'amend_closed': (
    'Amend closed record',
    'Kapalı kaydı düzeltme',
    'Rectificación de registro cerrado'
  ),
  'void_open': (
    'Void open record',
    'Açık kaydı geçersiz kılma',
    'Anulación de registro abierto'
  ),
  'close': ('Close', 'Kapatma', 'Cierre'),
  'apply': ('Apply', 'Uygulama', 'Aplicación'),
  'manage': ('Manage', 'Yönetim', 'Administración'),
};

String _locale(BuildContext context, (String, String, String) value) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => value.$2,
      'es' => value.$3,
      _ => value.$1,
    };

String auditLabel(BuildContext context, String key) =>
    _labels[key] == null ? key : _locale(context, _labels[key]!);

String auditSubject(BuildContext context, Object? value) {
  final code = value?.toString() ?? '—';
  final label = _subjects[code];
  return label == null ? code : '${_locale(context, label)} ($code)';
}

String auditAction(BuildContext context, Object? value) {
  final code = value?.toString() ?? '—';
  final label = _verbs[code.split('.').last];
  return label == null ? code : '${_locale(context, label)} ($code)';
}

String auditError(BuildContext context, String error) {
  if (error == 'Access forbidden.') return auditLabel(context, 'forbidden');
  final status = RegExp(r'^Request failed \((\d+)\)\.$').firstMatch(error);
  if (status != null) {
    return '${auditLabel(context, 'failure')} (${status.group(1)}).';
  }
  return auditLabel(context, 'unavailable');
}
