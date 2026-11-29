import 'package:material_ui/material_ui.dart';

import '../ui_service/tenant_users_controller.dart';
import 'shell.dart';
import 'admin_copy.dart';
import 'localized_copy.dart';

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
            title: Text(adminCopy(context, AdminCopy.editMembership)),
            content: SingleChildScrollView(
                child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: name,
                  decoration: InputDecoration(
                      labelText: adminCopy(context, AdminCopy.displayName)),
                ),
                Semantics(
                    label: copy(context, Copy.status),
                    child: DropdownButton<String>(
                      value: status,
                      items: [
                        DropdownMenuItem(
                            value: 'active',
                            child: Text(copy(context, Copy.active))),
                        DropdownMenuItem(
                          value: 'inactive',
                          child: Text(copy(context, Copy.inactive)),
                        ),
                      ],
                      onChanged: (value) {
                        if (value != null) setDialogState(() => status = value);
                      },
                    )),
                ListenableBuilder(
                  listenable: widget.controller,
                  builder: (context, _) {
                    final detail = widget.controller.detail;
                    return Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(copy(context, Copy.roles)),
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
                      Text(copy(context, Copy.locations)),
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
                          child: Text(
                              adminCopy(context, AdminCopy.issuePassword))),
                      if (widget.controller.error != null)
                        Semantics(
                            liveRegion: true,
                            child: Text(usersErrorCopy(
                                context, widget.controller.error!))),
                    ]);
                  },
                ),
              ],
            )),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(copy(context, Copy.cancel)),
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
                        child: Text(adminCopy(context, AdminCopy.save)),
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
              title: Text(adminCopy(context, AdminCopy.temporaryPassword)),
              content: SelectableText(
                  '${adminCopy(context, AdminCopy.credentialNotice)}\n$password'),
              actions: [
                TextButton(
                    onPressed: () => Navigator.pop(context),
                    child: Text(adminCopy(context, AdminCopy.close)))
              ],
            ),
        from: context);
  }

  Future<void> create() async {
    login.clear();
    name.clear();
    await dialog((context) => AlertDialog(
          title: Text(adminCopy(context, AdminCopy.createUser)),
          content: SingleChildScrollView(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextField(
                controller: login,
                decoration:
                    InputDecoration(labelText: copy(context, Copy.login))),
            TextField(
                controller: name,
                decoration: InputDecoration(
                    labelText: adminCopy(context, AdminCopy.displayName))),
            ListenableBuilder(
                listenable: widget.controller,
                builder: (context, _) => widget.controller.error == null
                    ? const SizedBox.shrink()
                    : Semantics(
                        liveRegion: true,
                        child: Text(usersErrorCopy(
                            context, widget.controller.error!)))),
          ])),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context),
                child: Text(copy(context, Copy.cancel))),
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
                    child: Text(adminCopy(context, AdminCopy.create)))),
          ],
        ));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) => Scaffold(
            appBar: AppBar(
                title: Text(copy(context, Copy.tenantUsers)),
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
                      tooltip: adminCopy(context, AdminCopy.createUser)),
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
                        Semantics(
                            liveRegion: true,
                            child: Text(usersErrorCopy(
                                context, widget.controller.error!))),
                        TextButton(
                          onPressed: widget.controller.load,
                          child: Text(adminCopy(context, AdminCopy.retry)),
                        ),
                      ],
                    ),
                  );
                }
                return Column(children: [
                  if (widget.controller.error != null && dialogs.isEmpty)
                    Semantics(
                        liveRegion: true,
                        child: Text(
                            usersErrorCopy(context, widget.controller.error!))),
                  Expanded(
                      child: widget.controller.users.isEmpty
                          ? Center(
                              child: Text(
                                  adminCopy(context, AdminCopy.noMemberships)))
                          : ListView.builder(
                              itemCount: widget.controller.users.length,
                              itemBuilder: (context, index) {
                                final user = widget.controller.users[index];
                                return ListTile(
                                  title: Text(user.displayName),
                                  subtitle:
                                      Text(statusCopy(context, user.status)),
                                  onTap: () => edit(index),
                                );
                              },
                            )),
                  Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        TextButton(
                            onPressed: widget.controller.offset > 0
                                ? () => widget.controller.page(-1)
                                : null,
                            child: Text(copy(context, Copy.previous))),
                        Text(
                            '${adminCopy(context, AdminCopy.offset)} ${widget.controller.offset}'),
                        TextButton(
                            onPressed: widget.controller.users.length == 25
                                ? () => widget.controller.page(1)
                                : null,
                            child: Text(copy(context, Copy.next))),
                      ])
                ]);
              },
            ),
          ));
}
