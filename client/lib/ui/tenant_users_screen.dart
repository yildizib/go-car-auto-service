import 'package:material_ui/material_ui.dart';

import '../ui_service/tenant_users_controller.dart';
import 'shell.dart';

class TenantUsersScreen extends StatefulWidget {
  const TenantUsersScreen({super.key, required this.controller});
  final TenantUsersController controller;

  @override
  State<TenantUsersScreen> createState() => _TenantUsersScreenState();
}

class _TenantUsersScreenState extends State<TenantUsersScreen> {
  final name = TextEditingController();
  final login = TextEditingController();
  final Set<DialogRoute<void>> dialogs = {};
  late int revision;
  int epoch = 0;

  @override
  void initState() {
    super.initState();
    revision = widget.controller.contextRevision;
    widget.controller.addListener(contextChanged);
    widget.controller.load();
  }

  void contextChanged() {
    if (revision == widget.controller.contextRevision) return;
    revision = widget.controller.contextRevision;
    _clearScreen();
    if (widget.controller.contextReady) {
      widget.controller.load();
    }
  }

  void _clearScreen() {
    epoch++;
    name.clear();
    login.clear();
    for (final route in dialogs.toList().reversed) {
      if (route.isActive) route.navigator?.removeRoute(route);
    }
    dialogs.clear();
  }

  @override
  void didUpdateWidget(covariant TenantUsersScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (identical(oldWidget.controller, widget.controller)) return;
    oldWidget.controller.removeListener(contextChanged);
    _clearScreen();
    revision = widget.controller.contextRevision;
    widget.controller.addListener(contextChanged);
    widget.controller.load();
  }

  Future<void> dialog(WidgetBuilder builder, {BuildContext? from}) async {
    final route = DialogRoute<void>(context: from ?? context, builder: builder);
    dialogs.add(route);
    await Navigator.of(from ?? context, rootNavigator: true).push(route);
    dialogs.remove(route);
  }

  @override
  void dispose() {
    widget.controller.removeListener(contextChanged);
    for (final route in dialogs.toList().reversed) {
      if (route.isActive) route.navigator?.removeRoute(route);
    }
    dialogs.clear();
    name.dispose();
    login.dispose();
    super.dispose();
  }

  Future<void> edit(int index) async {
    final user = widget.controller.users[index];
    final currentRevision = epoch;
    final selected = await widget.controller.select(index);
    if (!mounted || !selected || epoch != currentRevision) return;
    name.text = user.displayName;
    var status = user.status;
    await dialog(
      (context) => StatefulBuilder(
        builder: (context, setDialogState) {
          return AlertDialog(
            title: const Text('Edit membership'),
            content: SingleChildScrollView(
                child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: const InputDecoration(labelText: 'Display name'),
                ),
                DropdownButton<String>(
                  value: status,
                  items: const [
                    DropdownMenuItem(value: 'active', child: Text('Active')),
                    DropdownMenuItem(
                      value: 'inactive',
                      child: Text('Inactive'),
                    ),
                  ],
                  onChanged: (value) {
                    if (value != null) setDialogState(() => status = value);
                  },
                ),
                ListenableBuilder(
                  listenable: widget.controller,
                  builder: (context, _) {
                    final detail = widget.controller.detail;
                    return Column(mainAxisSize: MainAxisSize.min, children: [
                      const Text('Roles'),
                      for (final option in widget.controller.options['roles']!)
                        CheckboxListTile(
                          title: Text(option['name']!),
                          value:
                              detail?.roleIds.contains(option['id']) ?? false,
                          onChanged: detail == null || widget.controller.busy
                              ? null
                              : (value) => widget.controller.assign(
                                  'role', option['id']!, value ?? false),
                        ),
                      const Text('Locations'),
                      for (final option
                          in widget.controller.options['locations']!)
                        CheckboxListTile(
                          title: Text(option['name']!),
                          value: detail?.locationIds.contains(option['id']) ??
                              false,
                          onChanged: detail == null || widget.controller.busy
                              ? null
                              : (value) => widget.controller.assign(
                                  'location', option['id']!, value ?? false),
                        ),
                      TextButton(
                          onPressed: detail == null || widget.controller.busy
                              ? null
                              : () async {
                                  final started = epoch;
                                  final password =
                                      await widget.controller.reset();
                                  if (password != null &&
                                      context.mounted &&
                                      started == epoch &&
                                      ModalRoute.of(context)?.isCurrent ==
                                          true) {
                                    showCredential(context, password);
                                  }
                                },
                          child: const Text('Issue temporary password')),
                      Text(widget.controller.error ?? ''),
                    ]);
                  },
                ),
              ],
            )),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
              ListenableBuilder(
                  listenable: widget.controller,
                  builder: (context, _) => TextButton(
                        onPressed: widget.controller.busy ||
                                widget.controller.detail == null
                            ? null
                            : () async {
                                final started = epoch;
                                if (await widget.controller
                                        .save(index, name.text, status) &&
                                    context.mounted &&
                                    started == epoch &&
                                    ModalRoute.of(context)?.isCurrent == true) {
                                  Navigator.pop(context);
                                }
                              },
                        child: const Text('Save'),
                      )),
            ],
          );
        },
      ),
    );
  }

  void showCredential(BuildContext context, String password) {
    dialog(
        (context) => AlertDialog(
              title: const Text('Temporary password'),
              content: SelectableText(
                  'Give this password securely to the user. It expires in 24 hours.\n$password'),
              actions: [
                TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('Close'))
              ],
            ),
        from: context);
  }

  Future<void> create() async {
    login.clear();
    name.clear();
    await dialog((context) => AlertDialog(
          title: const Text('Create user'),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(
                controller: login,
                decoration: const InputDecoration(labelText: 'Login')),
            TextField(
                controller: name,
                decoration: const InputDecoration(labelText: 'Display name')),
            ListenableBuilder(
                listenable: widget.controller,
                builder: (context, _) => Text(widget.controller.error ?? '')),
          ]),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Cancel')),
            ListenableBuilder(
                listenable: widget.controller,
                builder: (context, _) => TextButton(
                    onPressed: widget.controller.busy
                        ? null
                        : () async {
                            final started = epoch;
                            final password = await widget.controller
                                .create(login.text, name.text);
                            if (password != null &&
                                context.mounted &&
                                started == epoch &&
                                ModalRoute.of(context)?.isCurrent == true) {
                              Navigator.pop(context);
                              if (mounted) {
                                showCredential(this.context, password);
                              }
                            }
                          },
                    child: const Text('Create'))),
          ],
        ));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) => Scaffold(
            appBar: AppBar(
                title: const Text('Tenant users'),
                bottom: PreferredSize(
                  preferredSize: Size.fromHeight(
                      MediaQuery.textScalerOf(context).scale(20) * 2 + 8),
                  child: ActiveContextHeader(
                      tenant: widget.controller.tenantName,
                      location: widget.controller.locationName),
                ),
                actions: [
                  IconButton(
                      onPressed: widget.controller.busy ||
                              !widget.controller.contextReady
                          ? null
                          : create,
                      icon: const Icon(Icons.person_add),
                      tooltip: 'Create user'),
                ]),
            body: ListenableBuilder(
              listenable: widget.controller,
              builder: (context, _) {
                if (widget.controller.loading) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (widget.controller.error != null &&
                    widget.controller.users.isEmpty) {
                  return Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(widget.controller.error!),
                        TextButton(
                          onPressed: widget.controller.load,
                          child: const Text('Retry'),
                        ),
                      ],
                    ),
                  );
                }
                return Column(children: [
                  Expanded(
                      child: widget.controller.users.isEmpty
                          ? const Center(child: Text('No memberships.'))
                          : ListView.builder(
                              itemCount: widget.controller.users.length,
                              itemBuilder: (context, index) {
                                final user = widget.controller.users[index];
                                return ListTile(
                                  title: Text(user.displayName),
                                  subtitle: Text(user.status),
                                  onTap: () => edit(index),
                                );
                              },
                            )),
                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    TextButton(
                        onPressed: widget.controller.offset > 0
                            ? () => widget.controller.page(-1)
                            : null,
                        child: const Text('Previous')),
                    Text('Offset ${widget.controller.offset}'),
                    TextButton(
                        onPressed: widget.controller.users.length == 25
                            ? () => widget.controller.page(1)
                            : null,
                        child: const Text('Next')),
                  ])
                ]);
              },
            ),
          ));
}
