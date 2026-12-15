import 'package:material_ui/material_ui.dart';
import '../ui_service/visit_controller.dart' show AmendmentPreview;

String amendmentCopy(BuildContext context, String en, String tr, String es) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => tr,
      'es' => es,
      _ => en,
    };

class AmendmentForm extends StatefulWidget {
  const AmendmentForm({
    super.key,
    required this.title,
    required this.editor,
    required this.labels,
    required this.busy,
    required this.onPreview,
    required this.onSubmit,
    required this.onBack,
    this.formatValue,
  });

  final String title;
  final Widget editor;
  final Map<String, String> labels;
  final bool busy;
  final Future<AmendmentPreview?> Function() onPreview;
  final Future<bool> Function(AmendmentPreview, String) onSubmit;
  final VoidCallback onBack;
  final String Function(String key, String value)? formatValue;

  @override
  State<AmendmentForm> createState() => _AmendmentFormState();
}

class _AmendmentFormState extends State<AmendmentForm> {
  final _reason = TextEditingController();
  AmendmentPreview? _preview;

  String copy(String en, String tr, String es) =>
      amendmentCopy(context, en, tr, es);

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _review() async {
    FocusScope.of(context).unfocus();
    final preview = await widget.onPreview();
    if (mounted && preview != null) setState(() => _preview = preview);
  }

  Future<void> _submit(AmendmentPreview preview) async {
    final reason = _reason.text.trim();
    if (reason.isEmpty ||
        reason.runes.length > 5000 ||
        reason.contains('\u0000')) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(copy(
              'Enter an amendment reason (up to 5,000 characters).',
              'Düzeltme gerekçesini girin (en fazla 5.000 karakter).',
              'Indica el motivo del cambio (hasta 5.000 caracteres).'))));
      return;
    }
    FocusScope.of(context).unfocus();
    final messenger = ScaffoldMessenger.of(context);
    final success = copy(
        'Amendment saved and audited.',
        'Düzeltme ve denetim kaydı kaydedildi.',
        'Cambio guardado y registrado en la auditoría.');
    if (await widget.onSubmit(preview, reason) && messenger.mounted) {
      messenger.clearSnackBars();
      messenger.showSnackBar(SnackBar(content: Text(success)));
    }
  }

  Widget _values(String title, Map<String, String?> fields) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          for (final entry in widget.labels.entries)
            Text('${entry.value}: ${_value(entry.key, fields[entry.key])}'),
        ],
      );

  String _value(String key, String? value) =>
      value == null ? '—' : widget.formatValue?.call(key, value) ?? value;

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(widget.title, style: Theme.of(context).textTheme.headlineSmall),
      if (preview == null) ...[
        widget.editor,
        FilledButton(
          onPressed: widget.busy ? null : _review,
          child: Text(copy(
              'Review amendment', 'Düzeltmeyi gözden geçir', 'Revisar cambio')),
        ),
      ] else ...[
        _values(copy('Current values', 'Mevcut değerler', 'Valores actuales'),
            preview.current),
        _values(
            copy('Proposed values', 'Önerilen değerler', 'Valores propuestos'),
            preview.proposed),
        TextField(
          controller: _reason,
          enabled: !widget.busy,
          maxLines: 3,
          decoration: InputDecoration(
              labelText: copy('Amendment reason', 'Düzeltme gerekçesi',
                  'Motivo del cambio')),
        ),
        FilledButton(
          onPressed: widget.busy ? null : () => _submit(preview),
          child: Text(copy(
              'Confirm amendment', 'Düzeltmeyi onayla', 'Confirmar cambio')),
        ),
      ],
      TextButton(
        onPressed: widget.busy
            ? null
            : preview == null
                ? widget.onBack
                : () => setState(() => _preview = null),
        child: Text(copy('Back', 'Geri', 'Volver')),
      ),
    ]);
  }
}
