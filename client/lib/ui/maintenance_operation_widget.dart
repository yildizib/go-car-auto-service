import 'package:material_ui/material_ui.dart';
import '../ui_service/maintenance_operation_controller.dart';

class PublishedMaintenanceChoice {
  const PublishedMaintenanceChoice(this.id, this.tr, this.en, this.es,
      {this.suggestAtKm});
  final String id, tr, en, es;
  final int? suggestAtKm;
  String title(String language) => language == 'tr'
      ? tr
      : language == 'es'
          ? es
          : en;
}

class MaintenanceOperationWidget extends StatefulWidget {
  const MaintenanceOperationWidget(
      {super.key,
      required this.controller,
      required this.publishedChoices,
      required this.canCreate,
      required this.canUpdateOperation,
      required this.canUpdateChecklist,
      required this.visitOpen});
  final MaintenanceOperationController controller;

  /// The integration owner supplies only revisions from the published choices endpoint.
  final List<PublishedMaintenanceChoice> publishedChoices;
  final bool canCreate, canUpdateOperation, canUpdateChecklist, visitOpen;
  @override
  State<MaintenanceOperationWidget> createState() =>
      _MaintenanceOperationWidgetState();
}

class _MaintenanceOperationWidgetState
    extends State<MaintenanceOperationWidget> {
  String? selected;
  String? _shownVersion;
  final note = TextEditingController();
  final reasons = <String, TextEditingController>{};
  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_synchronize);
    _synchronize();
  }

  @override
  void didUpdateWidget(covariant MaintenanceOperationWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_synchronize);
      _shownVersion = null;
      widget.controller.addListener(_synchronize);
      _synchronize();
    }
  }

  void _synchronize() {
    final detail = widget.controller.detail;
    if (detail == null) return;
    final key = '${detail.operation.id}:${detail.operation.version}';
    if (_shownVersion == key) return;
    _shownVersion = key;
    note.text = detail.operation.note ?? '';
    for (final item in detail.items) {
      reasons.putIfAbsent(item.id, () => TextEditingController()).text =
          item.reason ?? '';
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_synchronize);
    note.dispose();
    for (final value in reasons.values) {
      value.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final language = Localizations.localeOf(context).languageCode;
    String text(String en, String tr, String es) => language == 'tr'
        ? tr
        : language == 'es'
            ? es
            : en;
    String stateLabel(String state) => switch (state) {
          'pending' => text('Pending', 'Bekliyor', 'Pendiente'),
          'done' => text('Done', 'Tamamlandı', 'Hecho'),
          _ => text('Not applicable', 'Uygulanamaz', 'No aplicable'),
        };
    return ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) {
        final controller = widget.controller;
        final detail = controller.detail;
        return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (controller.stale)
            Text(controller.error == null
                ? text(
                    'This record changed. Current data reloaded.',
                    'Kayıt değişti. Güncel veriler yüklendi.',
                    'El registro cambió. Se cargaron los datos actuales.')
                : text(
                    'This record changed. Reload failed.',
                    'Kayıt değişti. Yeniden yüklenemedi.',
                    'El registro cambió. Falló la recarga.')),
          if (controller.error != null)
            Text(
                '${text('Unable to save or load', 'Kaydetme veya yükleme başarısız', 'No se pudo guardar o cargar')}: ${controller.error}'),
          if (detail == null && widget.canCreate && widget.visitOpen) ...[
            DropdownButtonFormField<String>(
              initialValue: selected,
              decoration: InputDecoration(
                  labelText: text('Published checklist',
                      'Yayımlanmış kontrol listesi', 'Lista publicada')),
              items: widget.publishedChoices
                  .map((choice) => DropdownMenuItem(
                      value: choice.id,
                      child: Text(
                          '${choice.title(language)}${choice.suggestAtKm == null ? '' : ' (${choice.suggestAtKm} km)'}')))
                  .toList(),
              onChanged: controller.busy
                  ? null
                  : (value) => setState(() => selected = value),
            ),
            FilledButton(
                onPressed: controller.busy || selected == null
                    ? null
                    : () => controller.create(selected!, note.text),
                child: Text(text(
                    'Confirm checklist', 'Listeyi onayla', 'Confirmar lista'))),
          ],
          if (detail != null) ...[
            TextField(
                controller: note,
                enabled: widget.visitOpen &&
                    widget.canUpdateOperation &&
                    !controller.busy,
                decoration: InputDecoration(
                    labelText: text(
                        'Operation note', 'İşlem notu', 'Nota de operación'))),
            if (widget.visitOpen && widget.canUpdateOperation)
              TextButton(
                  onPressed: controller.busy
                      ? null
                      : () => controller.saveNote(note.text),
                  child:
                      Text(text('Save note', 'Notu kaydet', 'Guardar nota'))),
            for (final item in detail.items) ...[
              ListTile(
                  title: Text(item.label(language)),
                  subtitle: Text(
                      '${stateLabel(item.status)} · ${item.updatedBy ?? item.createdBy} · ${(item.updatedAt ?? item.createdAt).toLocal()}${item.reason == null ? '' : '\n${item.reason}'}')),
              if (widget.visitOpen && widget.canUpdateChecklist) ...[
                TextField(
                    controller: reasons.putIfAbsent(item.id,
                        () => TextEditingController(text: item.reason)),
                    decoration: InputDecoration(
                        labelText: text('Not applicable reason',
                            'Uygulanamaz nedeni', 'Motivo de no aplicación'))),
                Wrap(children: [
                  for (final state in ['pending', 'done', 'not_applicable'])
                    TextButton(
                        onPressed: controller.busy
                            ? null
                            : () => controller.saveItem(
                                item,
                                state,
                                state == 'not_applicable'
                                    ? reasons[item.id]!.text
                                    : null),
                        child: Text(stateLabel(state))),
                ]),
              ],
            ],
          ],
        ]);
      },
    );
  }
}
