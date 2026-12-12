import 'package:material_ui/material_ui.dart';

import '../ui_service/visit_timeline_controller.dart';
import 'audit_copy.dart';

String _text(BuildContext context, String en, String tr, String es) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => tr,
      'es' => es,
      _ => en,
    };

class VisitTimeline extends StatefulWidget {
  const VisitTimeline({
    super.key,
    required this.controller,
    required this.visitId,
  });
  final VisitTimelineController controller;
  final String visitId;
  @override
  State<VisitTimeline> createState() => _VisitTimelineState();
}

class _VisitTimelineState extends State<VisitTimeline> {
  final from = TextEditingController(), to = TextEditingController();
  @override
  void initState() {
    super.initState();
    widget.controller.list(widget.visitId);
  }

  @override
  void didUpdateWidget(VisitTimeline oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller ||
        oldWidget.visitId != widget.visitId) {
      oldWidget.controller.clear(notify: false);
      from.clear();
      to.clear();
      widget.controller.list(widget.visitId);
    }
  }

  @override
  void dispose() {
    widget.controller.clear(notify: false);
    from.dispose();
    to.dispose();
    super.dispose();
  }

  String time(String value) => DateTime.parse(value).toLocal().toString();
  String text(String en, String tr, String es) => _text(context, en, tr, es);
  String? field(TextEditingController value) =>
      value.text.trim().isEmpty ? null : value.text.trim();
  void list([int page = 0]) => widget.controller.list(
        widget.visitId,
        start: field(from),
        end: field(to),
        page: page,
      );

  String fieldName(String key) => switch (key) {
        'status' => text('Status', 'Durum', 'Estado'),
        _ => text('Odometer (km)', 'Kilometre', 'Odómetro (km)'),
      };
  String fieldValue(Object? value) => switch (value) {
        'open' => text('Open', 'Açık', 'Abierta'),
        'closed' => text('Closed', 'Kapalı', 'Cerrada'),
        'canceled' => text('Canceled', 'İptal', 'Cancelada'),
        'pending' => text('Pending', 'Bekliyor', 'Pendiente'),
        'in_progress' => text('In progress', 'Sürüyor', 'En curso'),
        'completed' => text('Completed', 'Tamamlandı', 'Completada'),
        _ => '$value',
      };

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final c = widget.controller;
          final error = switch (c.error) {
            TimelineError.forbidden => text(
                'Timeline access forbidden.',
                'Zaman çizelgesine erişim yasak.',
                'Acceso al historial denegado.',
              ),
            TimelineError.expired => text(
                'Session expired.',
                'Oturum süresi doldu.',
                'La sesión ha caducado.',
              ),
            TimelineError.invalid => text(
                'Invalid filter.',
                'Geçersiz filtre.',
                'Filtro no válido.',
              ),
            TimelineError.unavailable => text(
                'Timeline unavailable.',
                'Zaman çizelgesi yüklenemedi.',
                'Historial no disponible.',
              ),
            null => null,
          };
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                text('Timeline', 'Zaman çizelgesi', 'Historial'),
                style: Theme.of(context).textTheme.titleLarge,
              ),
              if (c.loading) const LinearProgressIndicator(),
              if (error != null)
                Semantics(liveRegion: true, child: Text(error)),
              if (c.detail case final detail?) ...[
                TextButton(
                  onPressed: c.loading ? null : () => list(c.offset),
                  child: Text(
                    text(
                      'Back to timeline',
                      'Zaman çizelgesine dön',
                      'Volver al historial',
                    ),
                  ),
                ),
                Text('${detail.actorName} · ${time(detail.createdAt)}'),
                for (final event in detail.events)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${auditAction(context, event.action)} · ${auditSubject(context, event.subjectType)}',
                          ),
                          Text('${event.actorName} · ${time(event.createdAt)}'),
                          for (final entry in event.before.entries)
                            Text(
                              '${text('Before', 'Önce', 'Antes')} — ${fieldName(entry.key)}: ${fieldValue(entry.value)}',
                            ),
                          for (final entry in event.after.entries)
                            Text(
                              '${text('After', 'Sonra', 'Después')} — ${fieldName(entry.key)}: ${fieldValue(entry.value)}',
                            ),
                        ],
                      ),
                    ),
                  ),
              ] else ...[
                TextField(
                  controller: from,
                  decoration: InputDecoration(
                    labelText: auditLabel(context, 'from'),
                  ),
                ),
                TextField(
                  controller: to,
                  decoration:
                      InputDecoration(labelText: auditLabel(context, 'to')),
                ),
                TextButton(
                  onPressed: c.loading ? null : () => list(),
                  child: Text(auditLabel(context, 'apply')),
                ),
                if (!c.loading && c.error == null && c.items.isEmpty)
                  Text(
                    text(
                      'No timeline actions.',
                      'Zaman çizelgesinde işlem yok.',
                      'No hay acciones en el historial.',
                    ),
                  ),
                for (final action in c.items)
                  ListTile(
                    title: Text(
                      action.eventTypes
                          .map(
                            (e) =>
                                '${auditAction(context, e.action)} · ${auditSubject(context, e.subjectType)}',
                          )
                          .join('\n'),
                    ),
                    subtitle: Text(
                      '${action.actorName} · ${time(action.createdAt)} · ${action.eventCount}',
                    ),
                    onTap: c.loading ? null : () => c.show(action.requestId),
                  ),
                Wrap(
                  children: [
                    TextButton(
                      onPressed: c.loading || c.offset == 0
                          ? null
                          : () => list(c.offset - 25),
                      child: Text(auditLabel(context, 'previous')),
                    ),
                    TextButton(
                      onPressed: c.loading || !c.canNext
                          ? null
                          : () => list(c.offset + 25),
                      child: Text(auditLabel(context, 'next')),
                    ),
                  ],
                ),
              ],
            ],
          );
        },
      );
}
