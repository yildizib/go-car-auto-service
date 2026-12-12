import 'package:material_ui/material_ui.dart';

enum MaintenanceCopy {
  operations,
  maintenance,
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
    'Maintenance operations',
    'Bakım işlemleri',
    'Operaciones de mantenimiento'
  ),
  MaintenanceCopy.maintenance: ('Maintenance', 'Bakım', 'Mantenimiento'),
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
