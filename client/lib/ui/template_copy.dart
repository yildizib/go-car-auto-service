import 'package:material_ui/material_ui.dart';

enum TemplateCopy {
  templates,
  create,
  previous,
  next,
  back,
  backRevisions,
  revision,
  published,
  draft,
  locked,
  suggest,
  edit,
  publish,
  delete,
  newRevision,
  publishQuestion,
  deleteQuestion,
  publishExplanation,
  deleteExplanation,
  cancel,
  confirm,
  editor,
  code,
  turkish,
  english,
  spanish,
  title,
  item,
  mileage,
  moveUp,
  moveDown,
  remove,
  add,
  save,
  invalid,
  conflict,
  failure,
  unavailable,
  forbidden,
}

const _text = <TemplateCopy, (String, String, String)>{
  TemplateCopy.templates: (
    'Maintenance templates',
    'Bakım şablonları',
    'Plantillas de mantenimiento'
  ),
  TemplateCopy.create: ('Create template', 'Şablon oluştur', 'Crear plantilla'),
  TemplateCopy.previous: ('Previous page', 'Önceki sayfa', 'Página anterior'),
  TemplateCopy.next: ('Next page', 'Sonraki sayfa', 'Página siguiente'),
  TemplateCopy.back: (
    'Back to templates',
    'Şablonlara dön',
    'Volver a plantillas'
  ),
  TemplateCopy.backRevisions: (
    'Back to revisions',
    'Revizyonlara dön',
    'Volver a revisiones'
  ),
  TemplateCopy.revision: ('revision', 'revizyon', 'revisión'),
  TemplateCopy.published: ('Published', 'Yayımlandı', 'Publicada'),
  TemplateCopy.draft: ('Draft', 'Taslak', 'Borrador'),
  TemplateCopy.locked: (
    'Published — locked',
    'Yayımlandı — kilitli',
    'Publicada — bloqueada'
  ),
  TemplateCopy.suggest: (
    'Suggested mileage (km)',
    'Önerilen kilometre (km)',
    'Kilometraje sugerido (km)'
  ),
  TemplateCopy.edit: ('Edit draft', 'Taslağı düzenle', 'Editar borrador'),
  TemplateCopy.publish: ('Publish', 'Yayımla', 'Publicar'),
  TemplateCopy.delete: ('Delete draft', 'Taslağı sil', 'Eliminar borrador'),
  TemplateCopy.newRevision: (
    'Create new revision',
    'Yeni revizyon oluştur',
    'Crear nueva revisión'
  ),
  TemplateCopy.publishQuestion: (
    'Publish revision?',
    'Revizyon yayımlansın mı?',
    '¿Publicar revisión?'
  ),
  TemplateCopy.deleteQuestion: (
    'Delete draft?',
    'Taslak silinsin mi?',
    '¿Eliminar borrador?'
  ),
  TemplateCopy.publishExplanation: (
    'Published revisions and their items cannot be changed.',
    'Yayımlanan revizyonlar ve maddeleri değiştirilemez.',
    'Las revisiones publicadas y sus elementos no se pueden modificar.'
  ),
  TemplateCopy.deleteExplanation: (
    'The draft will be moved to trash.',
    'Taslak çöp kutusuna taşınacak.',
    'El borrador se moverá a la papelera.'
  ),
  TemplateCopy.cancel: ('Cancel', 'İptal', 'Cancelar'),
  TemplateCopy.confirm: ('Confirm', 'Onayla', 'Confirmar'),
  TemplateCopy.editor: (
    'Template editor',
    'Şablon düzenleyici',
    'Editor de plantillas'
  ),
  TemplateCopy.code: ('Code', 'Kod', 'Código'),
  TemplateCopy.turkish: ('Turkish', 'Türkçe', 'Turco'),
  TemplateCopy.english: ('English', 'İngilizce', 'Inglés'),
  TemplateCopy.spanish: ('Spanish', 'İspanyolca', 'Español'),
  TemplateCopy.title: ('Title', 'Başlık', 'Título'),
  TemplateCopy.item: ('Item', 'Madde', 'Elemento'),
  TemplateCopy.mileage: (
    'Suggested mileage (km), optional',
    'Önerilen kilometre (km), isteğe bağlı',
    'Kilometraje sugerido (km), opcional'
  ),
  TemplateCopy.moveUp: (
    'Move item up',
    'Maddeyi yukarı taşı',
    'Subir elemento'
  ),
  TemplateCopy.moveDown: (
    'Move item down',
    'Maddeyi aşağı taşı',
    'Bajar elemento'
  ),
  TemplateCopy.remove: ('Remove item', 'Maddeyi kaldır', 'Quitar elemento'),
  TemplateCopy.add: ('Add item', 'Madde ekle', 'Añadir elemento'),
  TemplateCopy.save: ('Save draft', 'Taslağı kaydet', 'Guardar borrador'),
  TemplateCopy.invalid: (
    'Complete all three languages and enter a valid mileage.',
    'Üç dili de doldurun ve geçerli bir kilometre girin.',
    'Complete los tres idiomas e introduzca un kilometraje válido.'
  ),
  TemplateCopy.conflict: (
    'Conflict: reload before saving.',
    'Çakışma: kaydetmeden önce yeniden yükleyin.',
    'Conflicto: vuelva a cargar antes de guardar.'
  ),
  TemplateCopy.failure: (
    'Request failed',
    'İstek başarısız',
    'Error de solicitud'
  ),
  TemplateCopy.unavailable: (
    'Unable to load templates.',
    'Şablonlar yüklenemedi.',
    'No se pudieron cargar las plantillas.'
  ),
  TemplateCopy.forbidden: (
    'Access forbidden.',
    'Erişim yasak.',
    'Acceso denegado.'
  ),
};

String templateCopy(BuildContext context, TemplateCopy key) {
  final text = _text[key]!;
  return switch (Localizations.localeOf(context).languageCode) {
    'tr' => text.$2,
    'es' => text.$3,
    _ => text.$1,
  };
}

String templateContent(BuildContext context, Map row, String prefix) {
  final suffix = switch (Localizations.localeOf(context).languageCode) {
    'tr' => 'Tr',
    'es' => 'Es',
    _ => 'En',
  };
  return row['$prefix$suffix']?.toString() ?? '—';
}

String templateError(BuildContext context, String error) {
  if (error == 'Conflict: reload before saving.') {
    return templateCopy(context, TemplateCopy.conflict);
  }
  final match = RegExp(r'^Request failed \((\d+)\)\.$').firstMatch(error);
  if (match != null) {
    final status = match.group(1);
    if (status == '403') return templateCopy(context, TemplateCopy.forbidden);
    return '${templateCopy(context, TemplateCopy.failure)} ($status).';
  }
  return templateCopy(context, TemplateCopy.unavailable);
}
