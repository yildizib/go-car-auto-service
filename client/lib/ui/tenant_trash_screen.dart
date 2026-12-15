import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import '../ui_service/tenant_trash_controller.dart';
import 'localized_copy.dart';
import 'shell.dart';

String _text(BuildContext context, String tr, String es, String en) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => tr,
      'es' => es,
      _ => en,
    };

String _kindLabel(BuildContext context, TrashKind kind) => switch (kind) {
      TrashKind.customers =>
        _text(context, 'Müşteriler', 'Clientes', 'Customers'),
      TrashKind.vehicles => _text(context, 'Araçlar', 'Vehículos', 'Vehicles'),
      TrashKind.appointments => _text(
          context,
          'Randevular',
          'Citas',
          'Appointments',
        ),
      TrashKind.roles => _text(context, 'Roller', 'Roles', 'Roles'),
      TrashKind.drafts => _text(
          context,
          'Şablon taslakları',
          'Borradores de plantilla',
          'Template drafts',
        ),
      TrashKind.operations => _text(
          context,
          'İşlemler',
          'Operaciones',
          'Operations',
        ),
      TrashKind.parts => _text(context, 'Parçalar', 'Piezas', 'Parts'),
      TrashKind.media => _text(
          context,
          'Medya bağlantıları',
          'Enlaces multimedia',
          'Media links',
        ),
    };

class TenantTrashScreen extends StatelessWidget {
  const TenantTrashScreen({
    super.key,
    required this.controller,
    required this.administration,
    required this.shell,
    this.onChangeLocation,
    this.onSignOut,
  });

  final TenantTrashController controller;
  final TenantAdministrationController administration;
  final ShellController shell;
  final VoidCallback? onChangeLocation, onSignOut;

  String _entryName(TrashEntry entry) {
    final person = [entry.fields['firstName'], entry.fields['lastName']]
        .whereType<String>()
        .where((name) => name.isNotEmpty)
        .join(' ');
    if (person.isNotEmpty) return person;
    for (final key in [
      'organizationName',
      'displayName',
      'name',
      'title',
      'plateNumber',
      'plate',
      'contactName',
      'summary',
      'note',
    ]) {
      final value = entry.fields[key];
      if (value is String && value.isNotEmpty) return value;
    }
    return '#${entry.id}';
  }

  Iterable<Widget> _recordDetails(
    BuildContext context,
    TrashKind kind,
    TrashEntry entry,
  ) sync* {
    final fields = switch (kind) {
      TrashKind.customers => [
          ('phone', 'Telefon', 'Teléfono', 'Phone'),
          ('email', 'E-posta', 'Correo', 'Email'),
        ],
      TrashKind.vehicles => [
          ('make', 'Marka', 'Marca', 'Make'),
          ('model', 'Model', 'Modelo', 'Model'),
          ('vin', 'Şasi numarası', 'VIN', 'VIN'),
        ],
      TrashKind.appointments => [
          ('reason', 'Neden', 'Motivo', 'Reason'),
          ('contactPhone', 'Telefon', 'Teléfono', 'Phone'),
        ],
      TrashKind.roles => <(String, String, String, String)>[],
      TrashKind.drafts => [
          ('templateId', 'Şablon', 'Plantilla', 'Template'),
          ('revisionNo', 'Revizyon', 'Revisión', 'Revision'),
        ],
      TrashKind.operations => [
          ('visitId', 'Ziyaret', 'Visita', 'Visit'),
          ('note', 'Not', 'Nota', 'Note'),
        ],
      TrashKind.parts => [
          ('code', 'Kod', 'Código', 'Code'),
          ('quantity', 'Adet', 'Cantidad', 'Quantity'),
          ('operationId', 'İşlem', 'Operación', 'Operation'),
        ],
      TrashKind.media => [
          ('operationId', 'İşlem', 'Operación', 'Operation'),
          ('assetId', 'Görsel', 'Imagen', 'Image'),
        ],
    };
    for (final (key, tr, es, en) in fields) {
      final value = entry.fields[key];
      if (value != null && value != '') {
        yield SelectableText('${_text(context, tr, es, en)}: $value');
      }
    }
  }

  String _metadata(BuildContext context, TrashEntry entry) {
    final local = entry.deletedAt.toLocal();
    final material = MaterialLocalizations.of(context);
    final date = material.formatMediumDate(local);
    final time = material.formatTimeOfDay(TimeOfDay.fromDateTime(local));
    final actor = _text(context, 'Silen', 'Eliminado por', 'Deleted by');
    final location = entry.fields['locationId'];
    final branch = _text(context, 'Şube', 'Sede', 'Location');
    return '$date · $time\n$actor #${entry.deletedBy}'
        '${location == null ? '' : ' · $branch #$location'}';
  }

  String _problem(BuildContext context, TrashProblem problem) =>
      switch (problem) {
        TrashProblem.forbidden => _text(
            context,
            'Erişim izniniz yok.',
            'Acceso denegado.',
            'Access forbidden.',
          ),
        TrashProblem.conflict => _text(
            context,
            'Kayıt değişti veya geri yükleme koşulları sağlanmıyor. Yeniden yükleyin.',
            'El registro cambió o ya no se puede restaurar. Vuelve a cargarlo.',
            'The record changed or no longer meets the restore conditions. Reload to continue.',
          ),
        TrashProblem.missing => _text(
            context,
            'Kayıt çöp kutusunda bulunamadı.',
            'El registro no está en la papelera.',
            'The record was not found in trash.',
          ),
        TrashProblem.failed => _text(
            context,
            'İstek tamamlanamadı.',
            'No se pudo completar la solicitud.',
            'The request could not be completed.',
          ),
      };

  @override
  Widget build(BuildContext context) => Shell(
        controller: shell,
        onChangeLocation: onChangeLocation,
        onSignOut: onSignOut,
        content: ListenableBuilder(
          listenable: Listenable.merge([controller, administration]),
          builder: (context, _) {
            final kinds = TrashKind.values
                .where(
                  (kind) =>
                      administration.allows('trash.read') &&
                      kind.permissions.every(administration.allows),
                )
                .toList();
            final selected =
                kinds.contains(controller.kind) ? controller.kind : null;
            final detail = controller.detail;
            final problem = controller.problem;
            final busy = controller.loading;

            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  copy(context, Copy.trash),
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                if (administration.loading)
                  const LinearProgressIndicator()
                else if (kinds.isEmpty)
                  Text(_problem(context, TrashProblem.forbidden))
                else ...[
                  DropdownButton<TrashKind>(
                    isExpanded: true,
                    value: selected,
                    hint: Text(
                      _text(
                        context,
                        'Kayıt türü',
                        'Tipo de registro',
                        'Record type',
                      ),
                    ),
                    items: [
                      for (final kind in kinds)
                        DropdownMenuItem(
                          value: kind,
                          child: Text(_kindLabel(context, kind)),
                        ),
                    ],
                    onChanged: busy
                        ? null
                        : (kind) {
                            if (kind != null) controller.list(kind);
                          },
                  ),
                  if (busy)
                    const LinearProgressIndicator()
                  else if (selected != null) ...[
                    if (problem != null) ...[
                      Text(_problem(context, problem)),
                      TextButton(
                        onPressed: () => controller.list(selected),
                        child: Text(
                          _text(context, 'Yeniden yükle', 'Recargar', 'Reload'),
                        ),
                      ),
                    ] else if (detail != null) ...[
                      TextButton(
                        onPressed: () =>
                            controller.list(selected, page: controller.offset),
                        child: Text(
                          _text(
                            context,
                            'Listeye dön',
                            'Volver a la lista',
                            'Back to list',
                          ),
                        ),
                      ),
                      ListTile(
                        title: Text(_entryName(detail)),
                        subtitle: Text(_metadata(context, detail)),
                      ),
                      SelectableText('#${detail.id}'),
                      ..._recordDetails(context, selected, detail),
                      if (administration.allows('trash.restore'))
                        FilledButton(
                          onPressed: controller.restore,
                          child: Text(
                            _text(
                                context, 'Geri yükle', 'Restaurar', 'Restore'),
                          ),
                        ),
                    ] else ...[
                      if (controller.items.isEmpty)
                        Text(
                          _text(
                            context,
                            'Kayıt yok.',
                            'No hay registros.',
                            'No records.',
                          ),
                        ),
                      for (final entry in controller.items)
                        ListTile(
                          title: Text(_entryName(entry)),
                          subtitle: Text(_metadata(context, entry)),
                          onTap: () => controller.inspect(selected, entry.id),
                        ),
                      if (controller.offset > 0)
                        TextButton(
                          onPressed: () => controller.list(
                            selected,
                            page: controller.offset - 25,
                          ),
                          child: Text(
                            _text(context, 'Önceki', 'Anterior', 'Previous'),
                          ),
                        ),
                      if (controller.items.length == 25 &&
                          controller.offset < 1000000)
                        TextButton(
                          onPressed: () => controller.list(
                            selected,
                            page: controller.offset + 25,
                          ),
                          child: Text(
                            _text(context, 'Sonraki', 'Siguiente', 'Next'),
                          ),
                        ),
                    ],
                  ],
                ],
              ],
            );
          },
        ),
      );
}
