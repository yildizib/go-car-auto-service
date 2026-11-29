import 'dart:convert';

import 'package:material_ui/material_ui.dart';

import '../ui_service/audit_controller.dart';
import '../ui_service/shell_controller.dart';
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
  static const fields = {
    'actorId': 'Actor ID',
    'from': 'From (ISO offset)',
    'to': 'To (ISO offset)',
    'locationId': 'Location ID',
    'subjectType': 'Subject type',
    'subjectId': 'Subject ID',
    'action': 'Action',
    'reason': 'Reason',
    'before': 'Before (status or name)',
    'after': 'After (status or name)',
    'requestId': 'Request ID',
  };
  final inputs = <String, TextEditingController>{};
  late int contextRevision;
  @override
  void initState() {
    super.initState();
    for (final key in fields.keys) {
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
                const Text('Audit inspection', style: TextStyle(fontSize: 22)),
                if (c.detail != null) ...[
                  TextButton(
                    onPressed: () => c.list(page: c.offset),
                    child: const Text('Back to audit list'),
                  ),
                  for (final entry in c.detail!.entries)
                    SelectableText(
                      '${entry.key}: ${entry.key == 'createdAt' ? displayTime(entry.value) : entry.value is Map || entry.value is List ? jsonEncode(entry.value) : entry.value ?? '—'}',
                    ),
                ] else ...[
                  ExpansionTile(
                    title: const Text('Filters'),
                    children: [
                      for (final entry in fields.entries)
                        TextField(
                          controller: inputs[entry.key],
                          decoration: InputDecoration(labelText: entry.value),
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
                        child: const Text('Apply filters'),
                      ),
                    ],
                  ),
                  if (!c.loading && c.error == null && c.items.isEmpty)
                    const Text('No audit events.'),
                  for (final item in c.items)
                    ListTile(
                      title: Text(
                        '${item['action']} — ${item['subjectType']} #${item['subjectId']}',
                      ),
                      subtitle: Text(
                        '${item['actorName']} · ${displayTime(item['createdAt'])}',
                      ),
                      onTap: () => c.show('${item['id']}'),
                    ),
                  Row(
                    children: [
                      TextButton(
                        onPressed: c.loading || c.offset == 0
                            ? null
                            : () => c.list(page: c.offset - 25),
                        child: const Text('Previous'),
                      ),
                      TextButton(
                        onPressed: c.loading ||
                                c.items.length < 25 ||
                                c.offset >= 1000000
                            ? null
                            : () => c.list(page: c.offset + 25),
                        child: const Text('Next'),
                      ),
                    ],
                  ),
                ],
                if (c.loading) const Center(child: CircularProgressIndicator()),
                if (c.error != null) Text(c.error!),
              ],
            );
          },
        ),
      );
}
