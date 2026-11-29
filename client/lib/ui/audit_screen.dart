import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import '../ui_service/audit_controller.dart';
import '../ui_service/shell_controller.dart';
import 'audit_copy.dart';
import 'shell.dart';

class AuditScreen extends StatefulWidget {
  const AuditScreen({
    super.key,
    required this.controller,
    required this.shell,
    this.onChangeLocation,
    this.onSignOut,
  });
  final AuditController controller;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;
  @override
  State<AuditScreen> createState() => _AuditScreenState();
}

class _AuditScreenState extends State<AuditScreen> {
  static const fields = [
    'actorId',
    'from',
    'to',
    'locationId',
    'subjectType',
    'subjectId',
    'action',
    'reason',
    'before',
    'after',
    'requestId',
  ];
  final inputs = <String, TextEditingController>{};
  late int contextRevision;
  @override
  void initState() {
    super.initState();
    for (final key in fields) {
      inputs[key] = TextEditingController(text: widget.controller.filters[key]);
    }
    contextRevision = widget.controller.contextRevision;
    widget.controller.addListener(_clearOnContextChange);
    widget.controller.list();
  }

  void _clearOnContextChange() {
    if (contextRevision == widget.controller.contextRevision) return;
    contextRevision = widget.controller.contextRevision;
    for (final input in inputs.values) {
      input.clear();
    }
  }

  @override
  void didUpdateWidget(covariant AuditScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_clearOnContextChange);
      contextRevision = widget.controller.contextRevision;
      for (final input in inputs.values) {
        input.clear();
      }
      widget.controller.addListener(_clearOnContextChange);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_clearOnContextChange);
    for (final input in inputs.values) {
      input.dispose();
    }
    super.dispose();
  }

  String displayTime(Object? value) {
    final time = value is String ? DateTime.tryParse(value) : null;
    return time == null ? '—' : time.toLocal().toString();
  }

  String displayValue(BuildContext context, MapEntry<String, Object?> entry) {
    final value = entry.value;
    return switch (entry.key) {
      'createdAt' => displayTime(value),
      'action' => auditAction(context, value),
      'subjectType' => auditSubject(context, value),
      _ => value is Map || value is List
          ? jsonEncode(value)
          : value?.toString() ?? '—',
    };
  }

  @override
  Widget build(BuildContext context) => Shell(
        controller: widget.shell,
        onChangeLocation: widget.onChangeLocation,
        onSignOut: widget.onSignOut,
        content: ListenableBuilder(
          listenable: widget.controller,
          builder: (context, _) {
            final c = widget.controller;
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                Text(auditLabel(context, 'title'),
                    style: const TextStyle(fontSize: 22)),
                if (c.detail != null) ...[
                  TextButton(
                    onPressed: () => c.list(page: c.offset),
                    child: Text(auditLabel(context, 'back')),
                  ),
                  for (final entry in c.detail!.entries)
                    SelectableText(
                      '${auditLabel(context, entry.key)}: ${displayValue(context, entry)}',
                    ),
                ] else ...[
                  ExpansionTile(
                    title: Text(auditLabel(context, 'filters')),
                    children: [
                      for (final key in fields)
                        TextField(
                          controller: inputs[key],
                          decoration: InputDecoration(
                              labelText: auditLabel(context, key)),
                        ),
                      TextButton(
                        onPressed: () {
                          final query = <String, String>{};
                          for (final entry in inputs.entries) {
                            final value = entry.value.text.trim();
                            if (value.isNotEmpty) query[entry.key] = value;
                          }
                          c.list(query: query);
                        },
                        child: Text(auditLabel(context, 'apply')),
                      ),
                    ],
                  ),
                  if (!c.loading && c.error == null && c.items.isEmpty)
                    Text(auditLabel(context, 'empty')),
                  for (final item in c.items)
                    ListTile(
                      title: Text(
                        '${auditAction(context, item['action'])} — ${auditSubject(context, item['subjectType'])} #${item['subjectId']}',
                      ),
                      subtitle: Text(
                        '${item['actorName']} · ${displayTime(item['createdAt'])}',
                      ),
                      onTap: () => c.show('${item['id']}'),
                    ),
                  Wrap(
                    children: [
                      TextButton(
                        onPressed: c.loading || c.offset == 0
                            ? null
                            : () => c.list(page: c.offset - 25),
                        child: Text(auditLabel(context, 'previous')),
                      ),
                      TextButton(
                        onPressed: c.loading ||
                                c.items.length < 25 ||
                                c.offset >= 1000000
                            ? null
                            : () => c.list(page: c.offset + 25),
                        child: Text(auditLabel(context, 'next')),
                      ),
                    ],
                  ),
                ],
                if (c.loading) const Center(child: CircularProgressIndicator()),
                if (c.error != null)
                  Semantics(
                      liveRegion: true,
                      child: Text(auditError(context, c.error!))),
              ],
            );
          },
        ),
      );
}
