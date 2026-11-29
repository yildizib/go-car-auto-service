import 'package:material_ui/material_ui.dart';

import '../ui_service/shell_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'shell.dart';

enum _Section { roles, locations, settings }

class TenantRolesScreen extends StatelessWidget {
  const TenantRolesScreen(
      {super.key,
      required this.controller,
      required this.shell,
      this.onChangeLocation,
      this.onSignOut});
  final TenantAdministrationController controller;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;

  @override
  Widget build(BuildContext context) => _AdministrationScreen(
      controller: controller,
      section: _Section.roles,
      shell: shell,
      onChangeLocation: onChangeLocation,
      onSignOut: onSignOut);
}

class TenantLocationsScreen extends StatelessWidget {
  const TenantLocationsScreen(
      {super.key,
      required this.controller,
      required this.shell,
      this.onChangeLocation,
      this.onSignOut});
  final TenantAdministrationController controller;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;

  @override
  Widget build(BuildContext context) => _AdministrationScreen(
      controller: controller,
      section: _Section.locations,
      shell: shell,
      onChangeLocation: onChangeLocation,
      onSignOut: onSignOut);
}

class TenantSettingsScreen extends StatelessWidget {
  const TenantSettingsScreen(
      {super.key,
      required this.controller,
      required this.shell,
      this.onChangeLocation,
      this.onSignOut});
  final TenantAdministrationController controller;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;

  @override
  Widget build(BuildContext context) => _AdministrationScreen(
      controller: controller,
      section: _Section.settings,
      shell: shell,
      onChangeLocation: onChangeLocation,
      onSignOut: onSignOut);
}

class _AdministrationScreen extends StatefulWidget {
  const _AdministrationScreen(
      {required this.controller,
      required this.section,
      required this.shell,
      this.onChangeLocation,
      this.onSignOut});
  final TenantAdministrationController controller;
  final _Section section;
  final ShellController shell;
  final VoidCallback? onChangeLocation;
  final VoidCallback? onSignOut;

  @override
  State<_AdministrationScreen> createState() => _AdministrationScreenState();
}

class _AdministrationScreenState extends State<_AdministrationScreen> {
  final name = TextEditingController();
  List<Map<String, Object?>> records = [];
  List<String> catalog = [];
  Set<String> grants = {};
  Map<String, Object?>? selected;
  String status = 'active';
  String locale = 'en';
  bool busy = false;
  bool loaded = false;
  String? problem;
  int revision = 0;
  int operation = 0;

  String get path => switch (widget.section) {
        _Section.roles => '/roles',
        _Section.locations => '/locations',
        _Section.settings => '/settings',
      };
  String get permission => switch (widget.section) {
        _Section.roles => 'role.manage',
        _Section.locations => 'location.manage',
        _Section.settings => 'tenant.settings',
      };
  String get title => switch (widget.section) {
        _Section.roles => 'Roles',
        _Section.locations => 'Locations',
        _Section.settings => 'Tenant settings',
      };

  @override
  void initState() {
    super.initState();
    revision = widget.controller.dataRevision;
    widget.controller.addListener(_changed);
    WidgetsBinding.instance.addPostFrameCallback((_) => _changed());
  }

  @override
  void didUpdateWidget(covariant _AdministrationScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_changed);
      widget.controller.addListener(_changed);
      revision = -1;
      _changed();
    }
  }

  void _changed() {
    if (!mounted) return;
    if (revision != widget.controller.dataRevision) {
      revision = widget.controller.dataRevision;
      operation++;
      records = [];
      catalog = [];
      grants = {};
      selected = null;
      name.clear();
      loaded = false;
      busy = false;
      problem = null;
    }
    if (!widget.controller.loading &&
        widget.controller.allows(permission) &&
        !loaded &&
        !busy) {
      _load();
    } else {
      setState(() {});
    }
  }

  String _message(Object error) {
    if (error is AdministrationUiException) {
      return switch (error.problem) {
        AdministrationProblem.forbidden => 'Access forbidden.',
        AdministrationProblem.conflict =>
          'This record changed. Reload and try again.',
        AdministrationProblem.unauthorized => 'Your session has expired.',
        AdministrationProblem.notFound => 'This record is no longer available.',
        _ => 'Unable to complete the request.',
      };
    }
    return 'Unable to complete the request.';
  }

  Future<void> _run(Future<void> Function() action) async {
    if (busy) return;
    final current = ++operation;
    setState(() {
      busy = true;
      problem = null;
    });
    try {
      await action();
    } catch (error) {
      if (mounted && current == operation) problem = _message(error);
    } finally {
      if (mounted && current == operation) {
        setState(() => busy = false);
      }
    }
  }

  Future<void> _load() => _run(() async {
        final current = operation;
        if (widget.section == _Section.settings) {
          final found = await widget.controller.get(path);
          if (!mounted || current != operation) return;
          _select(found);
        } else {
          final found = await widget.controller.list(path);
          final keys = widget.section == _Section.roles
              ? await widget.controller.keys('/roles/catalog')
              : <String>[];
          if (!mounted || current != operation) return;
          records = found;
          catalog = keys;
        }
        loaded = true;
      });

  void _select(Map<String, Object?> record) {
    selected = record;
    name.text = record['name'] as String;
    status = record['status'] as String;
    locale = (record['defaultLocale'] as String?) ?? 'en';
  }

  Future<void> _open(Map<String, Object?> record) => _run(() async {
        final current = operation;
        final id = record['id'] as String;
        final detail = await widget.controller.get('$path/$id');
        final found = widget.section == _Section.roles
            ? await widget.controller.keys('$path/$id/permissions')
            : <String>[];
        if (!mounted || current != operation) return;
        _select(detail);
        grants = found.toSet();
      });

  Future<void> _save() => _run(() async {
        final value = name.text.trim();
        if (value.isEmpty || value.length > 200) {
          problem = 'Enter a name of 1 to 200 characters.';
          return;
        }
        final record = selected;
        if (widget.section == _Section.settings) {
          await widget.controller
              .updateSettings(record!['version'] as String, value, locale);
        } else if (record == null) {
          await widget.controller.create(path, value);
        } else {
          await widget.controller.updateRecord('$path/${record['id']}',
              record['version'] as String, value, status);
        }
        // Context revalidation clears the old selection and reloads the list.
      });

  Future<void> _grant(String key, bool value) => _run(() async {
        final record = selected!;
        await widget.controller.setGrant(
            record['id'] as String, key, record['version'] as String, value);
      });

  @override
  void dispose() {
    widget.controller.removeListener(_changed);
    operation++;
    name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Shell(
        controller: widget.shell,
        onChangeLocation: widget.onChangeLocation,
        onSignOut: widget.onSignOut,
        content: ListenableBuilder(
          listenable: widget.controller,
          builder: (context, _) {
            final access = widget.controller;
            if (access.loading) {
              return const Center(child: CircularProgressIndicator());
            }
            if (access.error) {
              return Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(access.errorStatus == 403
                      ? 'Access forbidden.'
                      : 'Unable to load access.'),
                  TextButton(
                      onPressed: access.refreshAccess,
                      child: const Text('Retry')),
                ]),
              );
            }
            if (!access.allows(permission)) {
              return const Center(child: Text('Access forbidden.'));
            }
            return ListView(padding: const EdgeInsets.all(16), children: [
              Text(title),
              if (busy) const LinearProgressIndicator(),
              if (problem != null) ...[
                Text(problem!),
                TextButton(
                  onPressed: busy
                      ? null
                      : () {
                          loaded = false;
                          selected = null;
                          name.clear();
                          _load();
                        },
                  child: const Text('Reload'),
                ),
              ],
              if (widget.section != _Section.settings) ...[
                for (final record in records)
                  ListTile(
                    title: Text(record['name'] as String),
                    subtitle: Text(record['status'] as String),
                    onTap: busy ? null : () => _open(record),
                  ),
                TextButton(
                  onPressed: busy
                      ? null
                      : () => setState(() {
                            selected = null;
                            grants = {};
                            status = 'active';
                            name.clear();
                          }),
                  child: Text(
                      'New ${widget.section == _Section.roles ? 'role' : 'location'}'),
                ),
              ],
              if (widget.section != _Section.settings || selected != null)
                _form(),
            ]);
          },
        ),
      );

  Widget _form() {
    final protected = selected?['protectedAdmin'] == true;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (protected)
        const Text('Tenant Admin is protected and cannot be edited.'),
      TextField(
        controller: name,
        enabled: !busy && !protected,
        maxLength: 200,
        decoration: const InputDecoration(labelText: 'Name'),
      ),
      if (widget.section == _Section.settings)
        DropdownButton<String>(
          value: locale,
          onChanged: busy ? null : (value) => setState(() => locale = value!),
          items: const [
            DropdownMenuItem(value: 'tr', child: Text('Turkish')),
            DropdownMenuItem(value: 'en', child: Text('English')),
            DropdownMenuItem(value: 'es', child: Text('Spanish')),
          ],
        )
      else if (selected != null)
        DropdownButton<String>(
          value: status,
          onChanged: busy || protected
              ? null
              : (value) => setState(() => status = value!),
          items: const [
            DropdownMenuItem(value: 'active', child: Text('Active')),
            DropdownMenuItem(value: 'inactive', child: Text('Inactive')),
          ],
        ),
      ElevatedButton(
        onPressed: busy || protected ? null : _save,
        child: Text(selected == null ? 'Create' : 'Save'),
      ),
      if (widget.section == _Section.roles && selected != null) ...[
        const Text('Permissions'),
        for (final key in catalog)
          CheckboxListTile(
            title: Text(key),
            value: grants.contains(key),
            onChanged: busy || protected
                ? null
                : (value) => _grant(key, value ?? false),
          ),
      ],
    ]);
  }
}
