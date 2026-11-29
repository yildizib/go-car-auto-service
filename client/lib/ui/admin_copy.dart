import 'package:material_ui/material_ui.dart';
import '../ui_service/tenant_users_controller.dart';

enum AdminCopy {
  conflict,
  expired,
  notFound,
  requestFailed,
  nameValidation,
  accessFailed,
  retry,
  reload,
  newRole,
  newLocation,
  protectedRole,
  name,
  create,
  save,
  permissions,
  editMembership,
  displayName,
  issuePassword,
  temporaryPassword,
  credentialNotice,
  close,
  createUser,
  noMemberships,
  offset,
  deniedUsers,
  membershipConflict,
  loadUsers,
  loadMembership,
  invalidLogin,
  userCreated,
  createFailed,
  passwordIssued,
  resetFailed,
  assignmentFailed,
  invalidName,
  membershipSaved,
  saveFailed,
  turkish,
  english,
  spanish,
  forbidden,
}

const _copy = <AdminCopy, (String, String, String)>{
  AdminCopy.conflict: (
    'This record changed. Reload and try again.',
    'Kayıt değişti. Yenileyip tekrar deneyin.',
    'El registro cambió. Actualice e inténtelo de nuevo.'
  ),
  AdminCopy.forbidden: (
    'Access forbidden.',
    'Erişim engellendi.',
    'Acceso denegado.'
  ),
  AdminCopy.expired: (
    'Your session has expired.',
    'Oturumunuzun süresi doldu.',
    'Su sesión ha caducado.'
  ),
  AdminCopy.notFound: (
    'This record is no longer available.',
    'Bu kayıt artık kullanılamıyor.',
    'Este registro ya no está disponible.'
  ),
  AdminCopy.requestFailed: (
    'Unable to complete the request.',
    'İstek tamamlanamadı.',
    'No se pudo completar la solicitud.'
  ),
  AdminCopy.nameValidation: (
    'Enter a name of 1 to 200 characters.',
    '1–200 karakterlik bir ad girin.',
    'Introduzca un nombre de 1 a 200 caracteres.'
  ),
  AdminCopy.accessFailed: (
    'Unable to load access.',
    'Erişim bilgileri yüklenemedi.',
    'No se pudo cargar el acceso.'
  ),
  AdminCopy.retry: ('Retry', 'Tekrar dene', 'Reintentar'),
  AdminCopy.reload: ('Reload', 'Yeniden yükle', 'Volver a cargar'),
  AdminCopy.newRole: ('New role', 'Yeni rol', 'Nuevo rol'),
  AdminCopy.newLocation: ('New location', 'Yeni şube', 'Nueva sede'),
  AdminCopy.protectedRole: (
    'Tenant Admin is protected and cannot be edited.',
    'İşletme yöneticisi korunur ve düzenlenemez.',
    'El administrador de la empresa está protegido y no se puede editar.'
  ),
  AdminCopy.name: ('Name', 'Ad', 'Nombre'),
  AdminCopy.create: ('Create', 'Oluştur', 'Crear'),
  AdminCopy.save: ('Save', 'Kaydet', 'Guardar'),
  AdminCopy.permissions: ('Permissions', 'İzinler', 'Permisos'),
  AdminCopy.editMembership: (
    'Edit membership',
    'Üyeliği düzenle',
    'Editar membresía'
  ),
  AdminCopy.displayName: ('Display name', 'Görünen ad', 'Nombre visible'),
  AdminCopy.issuePassword: (
    'Issue temporary password',
    'Geçici parola oluştur',
    'Emitir contraseña temporal'
  ),
  AdminCopy.temporaryPassword: (
    'Temporary password',
    'Geçici parola',
    'Contraseña temporal'
  ),
  AdminCopy.credentialNotice: (
    'Give this password securely to the user. It expires in 24 hours.',
    'Bu parolayı kullanıcıya güvenli şekilde iletin. 24 saat içinde sona erer.',
    'Entregue esta contraseña al usuario de forma segura. Caduca en 24 horas.'
  ),
  AdminCopy.close: ('Close', 'Kapat', 'Cerrar'),
  AdminCopy.createUser: ('Create user', 'Kullanıcı oluştur', 'Crear usuario'),
  AdminCopy.noMemberships: (
    'No memberships.',
    'Üyelik yok.',
    'No hay membresías.'
  ),
  AdminCopy.offset: ('Offset', 'Başlangıç', 'Desplazamiento'),
  AdminCopy.deniedUsers: (
    'You do not have permission to manage users.',
    'Kullanıcıları yönetme izniniz yok.',
    'No tiene permiso para gestionar usuarios.'
  ),
  AdminCopy.membershipConflict: (
    'The membership changed or this is the last administrator.',
    'Üyelik değişti veya bu son yönetici.',
    'La membresía cambió o este es el último administrador.'
  ),
  AdminCopy.loadUsers: (
    'Unable to load users.',
    'Kullanıcılar yüklenemedi.',
    'No se pudieron cargar los usuarios.'
  ),
  AdminCopy.loadMembership: (
    'Unable to load membership.',
    'Üyelik yüklenemedi.',
    'No se pudo cargar la membresía.'
  ),
  AdminCopy.invalidLogin: (
    'Enter a valid login and display name.',
    'Geçerli bir kullanıcı adı ve görünen ad girin.',
    'Introduzca un usuario y nombre visible válidos.'
  ),
  AdminCopy.userCreated: (
    'User created; refresh the list.',
    'Kullanıcı oluşturuldu; listeyi yenileyin.',
    'Usuario creado; actualice la lista.'
  ),
  AdminCopy.createFailed: (
    'Unable to create user; check the input and try again.',
    'Kullanıcı oluşturulamadı; bilgileri kontrol edip tekrar deneyin.',
    'No se pudo crear el usuario; compruebe los datos e inténtelo de nuevo.'
  ),
  AdminCopy.passwordIssued: (
    'Password issued; refresh the membership before further changes.',
    'Parola oluşturuldu; başka değişikliklerden önce üyeliği yenileyin.',
    'Contraseña emitida; actualice la membresía antes de realizar más cambios.'
  ),
  AdminCopy.resetFailed: (
    'Credential reset unavailable or membership changed.',
    'Parola sıfırlama kullanılamıyor veya üyelik değişti.',
    'No se puede restablecer la credencial o la membresía cambió.'
  ),
  AdminCopy.assignmentFailed: (
    'Assignment unavailable or membership changed.',
    'Atama kullanılamıyor veya üyelik değişti.',
    'La asignación no está disponible o la membresía cambió.'
  ),
  AdminCopy.invalidName: (
    'Enter a name between 1 and 200 characters without surrounding spaces.',
    'Başında veya sonunda boşluk olmayan 1–200 karakterlik bir ad girin.',
    'Introduzca un nombre de 1 a 200 caracteres sin espacios al principio ni al final.'
  ),
  AdminCopy.membershipSaved: (
    'Membership saved; refresh the list.',
    'Üyelik kaydedildi; listeyi yenileyin.',
    'Membresía guardada; actualice la lista.'
  ),
  AdminCopy.saveFailed: (
    'Unable to save membership.',
    'Üyelik kaydedilemedi.',
    'No se pudo guardar la membresía.'
  ),
  AdminCopy.turkish: ('Turkish', 'Türkçe', 'Turco'),
  AdminCopy.english: ('English', 'İngilizce', 'Inglés'),
  AdminCopy.spanish: ('Spanish', 'İspanyolca', 'Español'),
};

String adminCopy(BuildContext context, AdminCopy key) {
  final value = _copy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}

String usersErrorCopy(BuildContext context, TenantUsersProblem problem) =>
    adminCopy(
        context,
        switch (problem) {
          TenantUsersProblem.forbidden => AdminCopy.deniedUsers,
          TenantUsersProblem.conflict => AdminCopy.membershipConflict,
          TenantUsersProblem.loadUsers => AdminCopy.loadUsers,
          TenantUsersProblem.loadMembership => AdminCopy.loadMembership,
          TenantUsersProblem.invalidLogin => AdminCopy.invalidLogin,
          TenantUsersProblem.userCreated => AdminCopy.userCreated,
          TenantUsersProblem.createFailed => AdminCopy.createFailed,
          TenantUsersProblem.passwordIssued => AdminCopy.passwordIssued,
          TenantUsersProblem.resetFailed => AdminCopy.resetFailed,
          TenantUsersProblem.assignmentFailed => AdminCopy.assignmentFailed,
          TenantUsersProblem.invalidName => AdminCopy.invalidName,
          TenantUsersProblem.membershipSaved => AdminCopy.membershipSaved,
          TenantUsersProblem.saveFailed => AdminCopy.saveFailed,
        });

const _subjects = <String, (String, String, String)>{
  'appointment': ('Appointment', 'Randevu', 'Cita'),
  'customer': ('Customer', 'Müşteri', 'Cliente'),
  'vehicle': ('Vehicle', 'Araç', 'Vehículo'),
  'visit': ('Visit', 'Ziyaret', 'Visita'),
  'checklist': ('Checklist', 'Kontrol listesi', 'Lista de control'),
  'operation': ('Operation', 'İşlem', 'Operación'),
  'media': ('Media', 'Medya', 'Archivos'),
  'history': ('History', 'Geçmiş', 'Historial'),
  'template': ('Template', 'Şablon', 'Plantilla'),
  'user': ('User', 'Kullanıcı', 'Usuario'),
  'role': ('Role', 'Rol', 'Rol'),
  'location': ('Location', 'Şube', 'Sede'),
  'tenant': ('Tenant', 'İşletme', 'Empresa'),
  'audit': ('Audit', 'Denetim', 'Auditoría'),
  'trash': ('Trash', 'Çöp kutusu', 'Papelera'),
};
const _actions = <String, (String, String, String)>{
  'read': ('Read', 'Görüntüle', 'Consultar'),
  'create': ('Create', 'Oluştur', 'Crear'),
  'update': ('Update', 'Güncelle', 'Actualizar'),
  'cancel': ('Cancel', 'İptal et', 'Cancelar'),
  'delete': ('Delete', 'Sil', 'Eliminar'),
  'update_open': ('Update open', 'Açık kaydı güncelle', 'Actualizar abierto'),
  'amend_delivered': (
    'Amend delivered',
    'Teslim edileni düzelt',
    'Modificar entregado'
  ),
  'close': ('Close', 'Kapat', 'Cerrar'),
  'amend_closed': ('Amend closed', 'Kapananı düzelt', 'Modificar cerrado'),
  'apply': ('Apply', 'Uygula', 'Aplicar'),
  'void_open': ('Void open', 'Açık kaydı geçersiz kıl', 'Anular abierto'),
  'add': ('Add', 'Ekle', 'Añadir'),
  'manage': ('Manage', 'Yönet', 'Gestionar'),
  'settings': ('Settings', 'Ayarlar', 'Configuración'),
  'restore': ('Restore', 'Geri yükle', 'Restaurar'),
};

String permissionLabel(BuildContext context, String key) {
  final parts = key.split('.');
  if (parts.length != 2 ||
      !_subjects.containsKey(parts[0]) ||
      !_actions.containsKey(parts[1])) {
    return key;
  }
  String local((String, String, String) value) =>
      switch (Localizations.localeOf(context).languageCode) {
        'tr' => value.$2,
        'es' => value.$3,
        _ => value.$1,
      };
  return '${local(_subjects[parts[0]]!)} — ${local(_actions[parts[1]]!)}';
}
