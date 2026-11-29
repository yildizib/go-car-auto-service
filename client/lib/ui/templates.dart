import 'package:material_ui/material_ui.dart';

import '../ui_service/template_controller.dart';
import '../ui_service/shell_controller.dart';
import 'shell.dart';

class TemplateScreen extends StatefulWidget {
  const TemplateScreen({
    super.key,
    required this.controller,
    required this.shell,
    this.onChangeLocation,
    this.onSignOut,
  });
  final TemplateController controller;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;
  @override
  State<TemplateScreen> createState() => _TemplateScreenState();
}

class _TemplateScreenState extends State<TemplateScreen> {
  String? templateId;
  String? templateVersion;
  String? revisionId;
  bool editing = false;
  bool creating = false;
  bool nextRevision = false;
  @override
  void initState() {
    super.initState();
    widget.controller.list();
  }

  void _edit({bool create = false, bool next = false}) {
    setState(() {
      editing = true;
      creating = create;
      nextRevision = next;
    });
  }

  Future<void> _finishEdit(bool saved) async {
    final create = creating;
    final next = nextRevision;
    setState(() => editing = false);
    if (!saved) return;
    setState(() {
      revisionId = null;
    });
    if (templateId == null || create || next) {
      setState(() {
        templateId = null;
        templateVersion = null;
      });
      await widget.controller.list();
    } else {
      await widget.controller.listRevisions(templateId!);
    }
  }

  Future<void> _transition(String action) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          action == 'publish' ? 'Publish revision?' : 'Delete draft?',
        ),
        content: Text(
          action == 'publish'
              ? 'Published revisions and their items cannot be changed.'
              : 'The draft will be moved to trash.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final revision = Map<String, Object?>.from(
      widget.controller.detail!['revision'] as Map,
    );
    if (await widget.controller.transition(
          revisionId!,
          revision['version'] as String,
          action,
        ) &&
        mounted) {
      setState(() => revisionId = null);
      await widget.controller.listRevisions(templateId!);
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: !editing,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop && editing) _finishEdit(false);
        },
        child: Shell(
          controller: widget.shell,
          onChangeLocation: widget.onChangeLocation,
          onSignOut: widget.onSignOut,
          content: editing
              ? _TemplateEditor(
                  controller: widget.controller,
                  create: creating,
                  next: nextRevision,
                  templateId: templateId,
                  templateVersion: templateVersion,
                  detail: creating ? null : widget.controller.detail,
                  onFinished: _finishEdit,
                )
              : ListenableBuilder(
                  listenable: widget.controller,
                  builder: (context, _) {
                    final c = widget.controller;
                    final detail = c.detail;
                    final revision = revisionId != null && detail != null
                        ? Map<String, Object?>.from(detail['revision'] as Map)
                        : null;
                    return Column(
                      children: [
                        const Padding(
                          padding: EdgeInsets.all(12),
                          child: Text('Maintenance templates'),
                        ),
                        if (c.loading) const LinearProgressIndicator(),
                        if (c.error != null)
                          Padding(
                              padding: const EdgeInsets.all(12),
                              child: Text(c.error!)),
                        Expanded(
                          child: ListView(
                            padding: const EdgeInsets.all(16),
                            children: [
                              if (templateId == null) ...[
                                ElevatedButton(
                                  onPressed: c.loading
                                      ? null
                                      : () => _edit(create: true),
                                  child: const Text('Create template'),
                                ),
                                for (final template in c.templates)
                                  ListTile(
                                    title: Text('${template['code']}'),
                                    onTap: () async {
                                      templateId = template['id'] as String;
                                      templateVersion =
                                          template['version'] as String;
                                      await c.listRevisions(templateId!);
                                      if (mounted) setState(() {});
                                    },
                                  ),
                                Row(children: [
                                  TextButton(
                                      onPressed: c.loading ||
                                              c.templateOffset == 0
                                          ? null
                                          : () => c.list(
                                              offset: c.templateOffset - 25),
                                      child: const Text('Previous page')),
                                  TextButton(
                                      onPressed: c.loading ||
                                              c.templates.length < 25
                                          ? null
                                          : () => c.list(
                                              offset: c.templateOffset + 25),
                                      child: const Text('Next page')),
                                ]),
                              ] else if (revision == null) ...[
                                TextButton(
                                  onPressed: () {
                                    setState(() {
                                      templateId = null;
                                      templateVersion = null;
                                    });
                                    c.list();
                                  },
                                  child: const Text('Back to templates'),
                                ),
                                for (final row in c.revisions)
                                  ListTile(
                                    title: Text(
                                      '${row['titleEn']} — revision ${row['revisionNo']}',
                                    ),
                                    subtitle: Text('${row['status']}'),
                                    onTap: () async {
                                      revisionId = row['id'] as String;
                                      await c.show(revisionId!);
                                      if (mounted) setState(() {});
                                    },
                                  ),
                                Row(children: [
                                  TextButton(
                                      onPressed: c.loading ||
                                              c.revisionOffset == 0
                                          ? null
                                          : () => c.listRevisions(templateId!,
                                              offset: c.revisionOffset - 25),
                                      child: const Text('Previous page')),
                                  TextButton(
                                      onPressed: c.loading ||
                                              c.revisions.length < 25
                                          ? null
                                          : () => c.listRevisions(templateId!,
                                              offset: c.revisionOffset + 25),
                                      child: const Text('Next page')),
                                ]),
                              ] else ...[
                                TextButton(
                                  onPressed: () {
                                    setState(() => revisionId = null);
                                    c.listRevisions(templateId!);
                                  },
                                  child: const Text('Back to revisions'),
                                ),
                                Text(
                                  '${revision['titleEn']} — revision ${revision['revisionNo']}',
                                  style: Theme.of(context).textTheme.titleLarge,
                                ),
                                Text(
                                  revision['status'] == 'published'
                                      ? 'Published — locked'
                                      : 'Draft',
                                ),
                                if (detail!['publishedAt'] != null)
                                  Text(
                                    'Published: ${DateTime.parse(detail['publishedAt'] as String).toLocal()}',
                                  ),
                                if (revision['suggestAtKm'] != null)
                                  Text(
                                      'Suggested at ${revision['suggestAtKm']} km'),
                                for (final item in detail['items'] as List)
                                  ListTile(
                                    title: Text('${item['labelEn']}'),
                                    subtitle: Text(
                                      '${item['labelTr']} / ${item['labelEs']}',
                                    ),
                                  ),
                                if (revision['status'] == 'draft') ...[
                                  TextButton(
                                    onPressed: c.loading ? null : () => _edit(),
                                    child: const Text('Edit draft'),
                                  ),
                                  TextButton(
                                    onPressed: c.loading
                                        ? null
                                        : () => _transition('publish'),
                                    child: const Text('Publish'),
                                  ),
                                  TextButton(
                                    onPressed: c.loading
                                        ? null
                                        : () => _transition('delete'),
                                    child: const Text('Delete draft'),
                                  ),
                                ],
                                TextButton(
                                  onPressed: c.loading
                                      ? null
                                      : () => _edit(next: true),
                                  child: const Text('Create new revision'),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],
                    );
                  },
                ),
        ),
      );
}

class _TemplateEditor extends StatefulWidget {
  const _TemplateEditor({
    required this.controller,
    required this.create,
    required this.next,
    required this.onFinished,
    this.templateId,
    this.templateVersion,
    this.detail,
  });
  final TemplateController controller;
  final bool create;
  final bool next;
  final void Function(bool saved) onFinished;
  final String? templateId;
  final String? templateVersion;
  final Map<String, Object?>? detail;
  @override
  State<_TemplateEditor> createState() => _TemplateEditorState();
}

class _TemplateEditorState extends State<_TemplateEditor> {
  final code = TextEditingController();
  final km = TextEditingController();
  final titles = List.generate(3, (_) => TextEditingController());
  final List<List<TextEditingController>> items = [];
  Map<String, Object?>? revision;
  @override
  void initState() {
    super.initState();
    if (widget.detail != null) {
      revision = Map<String, Object?>.from(widget.detail!['revision'] as Map);
      for (final (i, key) in ['titleTr', 'titleEn', 'titleEs'].indexed) {
        titles[i].text = '${revision![key]}';
      }
      km.text = revision!['suggestAtKm']?.toString() ?? '';
      for (final item in widget.detail!['items'] as List) {
        items.add([
          for (final key in ['labelTr', 'labelEn', 'labelEs'])
            TextEditingController(text: '${item[key]}'),
        ]);
      }
    }
    if (items.isEmpty) _add();
  }

  void _add() => items.add(List.generate(3, (_) => TextEditingController()));
  @override
  void dispose() {
    code.dispose();
    km.dispose();
    for (final c in titles) {
      c.dispose();
    }
    for (final item in items) {
      for (final c in item) {
        c.dispose();
      }
    }
    super.dispose();
  }

  Map<String, String> labels(List<TextEditingController> fields) => {
        'tr': fields[0].text.trim(),
        'en': fields[1].text.trim(),
        'es': fields[2].text.trim(),
      };
  Future<void> save() async {
    final all = [titles, ...items];
    if ((widget.create && code.text.trim().isEmpty) ||
        all.any((row) => row.any((c) => c.text.trim().isEmpty)) ||
        (km.text.isNotEmpty &&
            (int.tryParse(km.text) == null ||
                int.parse(km.text) < 0 ||
                int.parse(km.text) > 2147483647))) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Complete all three languages and enter a valid mileage.',
          ),
        ),
      );
      return;
    }
    final body = <String, Object?>{
      'title': labels(titles),
      'suggestAtKm': km.text.isEmpty ? null : int.parse(km.text),
      'items': items.map(labels).toList(),
    };
    bool ok;
    if (widget.create) {
      body['code'] = code.text.trim();
      ok = await widget.controller.create(body);
    } else if (widget.next) {
      body['version'] = widget.templateVersion;
      ok = await widget.controller.createRevision(widget.templateId!, body);
    } else {
      body['version'] = revision!['version'];
      ok = await widget.controller.edit(revision!['id'] as String, body);
    }
    if (mounted && ok) widget.onFinished(true);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text('Template editor'),
            TextButton(
              onPressed: () => widget.onFinished(false),
              child: const Text('Back to templates'),
            ),
            if (widget.controller.error != null) Text(widget.controller.error!),
            if (widget.create)
              TextField(
                controller: code,
                decoration: const InputDecoration(labelText: 'Code'),
              ),
            for (final (i, language)
                in ['Turkish', 'English', 'Spanish'].indexed)
              TextField(
                controller: titles[i],
                decoration: InputDecoration(labelText: 'Title — $language'),
              ),
            TextField(
              controller: km,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Suggested mileage (km), optional',
              ),
            ),
            for (var index = 0; index < items.length; index++) ...[
              Row(
                children: [
                  Text('Item ${index + 1}'),
                  IconButton(
                    onPressed: index == 0
                        ? null
                        : () => setState(() {
                              final item = items.removeAt(index);
                              items.insert(index - 1, item);
                            }),
                    icon: const Icon(Icons.arrow_upward),
                  ),
                  IconButton(
                    onPressed: index == items.length - 1
                        ? null
                        : () => setState(() {
                              final item = items.removeAt(index);
                              items.insert(index + 1, item);
                            }),
                    icon: const Icon(Icons.arrow_downward),
                  ),
                  IconButton(
                    onPressed: items.length == 1
                        ? null
                        : () => setState(() {
                              final removed = items.removeAt(index);
                              for (final c in removed) {
                                c.dispose();
                              }
                            }),
                    icon: const Icon(Icons.delete),
                  ),
                ],
              ),
              for (final (i, language) in [
                'Turkish',
                'English',
                'Spanish',
              ].indexed)
                TextField(
                  controller: items[index][i],
                  decoration: InputDecoration(labelText: 'Item — $language'),
                ),
            ],
            TextButton(
              onPressed: () => setState(_add),
              child: const Text('Add item'),
            ),
            ElevatedButton(
              onPressed: widget.controller.loading ? null : save,
              child: const Text('Save draft'),
            ),
          ],
        ),
      );
}
