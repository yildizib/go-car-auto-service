import 'package:material_ui/material_ui.dart';

enum MaintenanceCopy {
  operations,
  maintenance,
  freeOperation,
  newFreeOperation,
  title,
  invalidTitle,
  invalidNote,
  review,
  backToEdit,
  edit,
  cancel,
  save,
  createdBy,
  updatedBy,
  loadOperationsFailed,
  newMaintenance,
  loadChoicesFailed,
  moreChoices,
  pending,
  done,
  notApplicable,
  reloaded,
  reloadFailed,
  saveFailed,
  checkOperationList,
  verifyFreeSave,
  reload,
  published,
  suggested,
  confirm,
  note,
  saveNote,
  reason,
}

const _copy = <MaintenanceCopy, (String, String, String)>{
  MaintenanceCopy.operations: (
    'Service operations',
    'Servis işlemleri',
    'Operaciones de servicio'
  ),
  MaintenanceCopy.maintenance: ('Maintenance', 'Bakım', 'Mantenimiento'),
  MaintenanceCopy.freeOperation: (
    'Free operation',
    'Serbest işlem',
    'Operación libre'
  ),
  MaintenanceCopy.newFreeOperation: (
    'Add free operation',
    'Serbest işlem ekle',
    'Añadir operación libre'
  ),
  MaintenanceCopy.title: ('Short title', 'Kısa başlık', 'Título breve'),
  MaintenanceCopy.invalidTitle: (
    'Enter a title of 1–120 characters.',
    '1–120 karakterlik bir başlık girin.',
    'Escribe un título de 1–120 caracteres.'
  ),
  MaintenanceCopy.invalidNote: (
    'Enter a note of 1–5000 characters.',
    '1–5000 karakterlik bir not girin.',
    'Escribe una nota de 1–5000 caracteres.'
  ),
  MaintenanceCopy.review: (
    'Review operation',
    'İşlemi gözden geçir',
    'Revisar operación'
  ),
  MaintenanceCopy.backToEdit: (
    'Back to editing',
    'Düzenlemeye dön',
    'Volver a editar'
  ),
  MaintenanceCopy.edit: (
    'Edit operation',
    'İşlemi düzenle',
    'Editar operación'
  ),
  MaintenanceCopy.cancel: ('Cancel', 'İptal', 'Cancelar'),
  MaintenanceCopy.save: (
    'Save operation',
    'İşlemi kaydet',
    'Guardar operación'
  ),
  MaintenanceCopy.createdBy: ('Created by', 'Oluşturan', 'Creado por'),
  MaintenanceCopy.updatedBy: (
    'Last updated by',
    'Son güncelleyen',
    'Última actualización por'
  ),
  MaintenanceCopy.loadOperationsFailed: (
    'Unable to load operations',
    'İşlemler yüklenemedi',
    'No se pudieron cargar las operaciones'
  ),
  MaintenanceCopy.newMaintenance: (
    'New maintenance',
    'Yeni bakım',
    'Nuevo mantenimiento'
  ),
  MaintenanceCopy.loadChoicesFailed: (
    'Unable to load checklists',
    'Listeler yüklenemedi',
    'No se pudieron cargar las listas'
  ),
  MaintenanceCopy.moreChoices: (
    'More checklists',
    'Diğer listeler',
    'Más listas'
  ),
  MaintenanceCopy.pending: ('Pending', 'Bekliyor', 'Pendiente'),
  MaintenanceCopy.done: ('Done', 'Tamamlandı', 'Hecho'),
  MaintenanceCopy.notApplicable: (
    'Not applicable',
    'Uygulanamaz',
    'No aplicable'
  ),
  MaintenanceCopy.reloaded: (
    'This record changed. Current data reloaded.',
    'Kayıt değişti. Güncel veriler yüklendi.',
    'El registro cambió. Se cargaron los datos actuales.'
  ),
  MaintenanceCopy.reloadFailed: (
    'This record changed. Reload failed.',
    'Kayıt değişti. Yeniden yüklenemedi.',
    'El registro cambió. Falló la recarga.'
  ),
  MaintenanceCopy.checkOperationList: (
    'Refresh operation list',
    'İşlem listesini yenile',
    'Actualizar lista de operaciones'
  ),
  MaintenanceCopy.verifyFreeSave: (
    'Save could not be confirmed. Check the operation before trying again.',
    'Kayıt doğrulanamadı. Yeniden denemeden önce işlemi kontrol edin.',
    'No se pudo confirmar el guardado. Comprueba la operación antes de volver a intentarlo.'
  ),
  MaintenanceCopy.saveFailed: (
    'Unable to save or load',
    'Kaydetme veya yükleme başarısız',
    'No se pudo guardar o cargar'
  ),
  MaintenanceCopy.reload: ('Reload', 'Yeniden yükle', 'Recargar'),
  MaintenanceCopy.published: (
    'Published checklist',
    'Yayımlanmış kontrol listesi',
    'Lista publicada'
  ),
  MaintenanceCopy.suggested: ('Suggested', 'Önerilen', 'Sugerido'),
  MaintenanceCopy.confirm: (
    'Confirm checklist',
    'Listeyi onayla',
    'Confirmar lista'
  ),
  MaintenanceCopy.note: ('Operation note', 'İşlem notu', 'Nota de operación'),
  MaintenanceCopy.saveNote: ('Save note', 'Notu kaydet', 'Guardar nota'),
  MaintenanceCopy.reason: (
    'Not applicable reason',
    'Uygulanamaz nedeni',
    'Motivo de no aplicación'
  ),
};

String maintenanceCopy(BuildContext context, MaintenanceCopy key) {
  final value = _copy[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => value.$2,
    'es' => value.$3,
    _ => value.$1,
  };
}
