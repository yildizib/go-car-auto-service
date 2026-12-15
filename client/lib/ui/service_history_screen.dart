import 'package:material_ui/material_ui.dart';
import '../ui_service/maintenance_panel_controller.dart';
import '../ui_service/service_history_controller.dart';
import '../ui_service/tenant_administration_controller.dart';
import 'maintenance_panel.dart';
import 'visit_copy.dart';
import 'visit_timeline_widget.dart';

String serviceHistoryTitle(BuildContext context) =>
    switch (Localizations.localeOf(context).languageCode) {
      'tr' => 'Servis geçmişi',
      'es' => 'Historial de servicio',
      _ => 'Service history',
    };

class ServiceHistoryScreen extends StatefulWidget {
  const ServiceHistoryScreen({
    super.key,
    required this.controller,
    required this.administration,
    required this.subjectName,
    this.createMaintenance,
  });

  final ServiceHistoryController controller;
  final TenantAdministrationController administration;
  final String subjectName;
  final MaintenancePanelController Function(String visit)? createMaintenance;

  @override
  State<ServiceHistoryScreen> createState() => _ServiceHistoryScreenState();
}

class _ServiceHistoryScreenState extends State<ServiceHistoryScreen> {
  final location = TextEditingController();
  String? status, associationState;

  ServiceHistoryController get controller => widget.controller;

  String text(String en, String tr, String es) =>
      switch (Localizations.localeOf(context).languageCode) {
        'tr' => tr,
        'es' => es,
        _ => en,
      };

  String copy(VisitCopy key) => visitCopy(context, key);

  bool permits(HistorySection section) {
    final access = widget.administration;
    final customer = controller.subject.kind == HistorySubjectKind.customer;
    return controller.contextCurrent &&
        access.allows('history.read') &&
        access.allows(customer ? 'customer.read' : 'vehicle.read') &&
        access.allows(section == HistorySection.visits
            ? 'visit.read'
            : customer
                ? 'vehicle.read'
                : 'customer.read');
  }

  @override
  void initState() {
    super.initState();
    widget.administration.addListener(accessChanged);
    switchTo(permits(HistorySection.visits)
        ? HistorySection.visits
        : HistorySection.associations);
  }

  void accessChanged() {
    final section = controller.section;
    if (section != null && !permits(section)) controller.clearAccess();
    setState(() {});
  }

  @override
  void dispose() {
    widget.administration.removeListener(accessChanged);
    location.dispose();
    controller.dispose();
    super.dispose();
  }

  void switchTo(HistorySection section) {
    if (!permits(section)) return;
    final id = location.text.trim();
    controller.search(
        section,
        switch (section) {
          HistorySection.visits => {
              if (id.isNotEmpty) 'locationId': id,
              if (status != null) 'status': status!,
            },
          HistorySection.associations => {
              if (associationState != null) 'state': associationState!,
            }
        });
  }

  String visitStatus(String status) => copy(switch (status) {
        'open' => VisitCopy.open,
        'closed' => VisitCopy.closedStatus,
        _ => VisitCopy.canceled,
      });

  String reference(HistoryReference value, {Visit? visit}) {
    final deleted = text('deleted', 'silinmiş', 'eliminado');
    return '${visit?.customerName ?? value.customerName}${value.customerDeleted ? ' ($deleted)' : ''}'
        ' · ${visit?.plate ?? value.plate}${value.vehicleDeleted ? ' ($deleted)' : ''}';
  }

  Widget filters(HistorySection section) => Column(children: [
        if (section == HistorySection.visits) ...[
          TextField(
            controller: location,
            keyboardType: TextInputType.number,
            decoration: InputDecoration(labelText: copy(VisitCopy.locationId)),
          ),
          DropdownButtonFormField<String>(
            initialValue: status ?? '',
            decoration: InputDecoration(labelText: copy(VisitCopy.status)),
            items: [
              DropdownMenuItem(
                  value: '', child: Text(copy(VisitCopy.allStatuses))),
              for (final value in ['open', 'closed', 'canceled'])
                DropdownMenuItem(value: value, child: Text(visitStatus(value))),
            ],
            onChanged: (value) => status = value == '' ? null : value,
          ),
        ] else
          DropdownButtonFormField<String>(
            initialValue: associationState ?? '',
            decoration: InputDecoration(labelText: copy(VisitCopy.status)),
            items: [
              DropdownMenuItem(
                  value: '', child: Text(copy(VisitCopy.allStatuses))),
              DropdownMenuItem(
                  value: 'current',
                  child: Text(text('Current', 'Güncel', 'Actual'))),
              DropdownMenuItem(
                  value: 'prior',
                  child: Text(text('Prior', 'Önceki', 'Anterior'))),
            ],
            onChanged: (value) => associationState = value == '' ? null : value,
          ),
        TextButton(
          onPressed: controller.loading ? null : () => switchTo(section),
          child: Text(copy(VisitCopy.apply)),
        ),
      ]);

  Widget detail(HistoryVisit row, Visit visit) {
    Widget line(VisitCopy key, String value) => Text('${copy(key)}: $value');
    Widget link(VisitCopy key, String id) => TextButton(
          onPressed:
              controller.loading ? null : () => controller.openLinked(id),
          child: Text('${copy(key)}: #$id'),
        );
    final locationName = visit.locationName ??
        (visit.locationId == row.visit.locationId ? row.locationName : null);
    final maintenance = widget.createMaintenance;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(reference(row.reference, visit: visit),
          style: Theme.of(context).textTheme.headlineSmall),
      line(
          VisitCopy.location,
          locationName == null
              ? '#${visit.locationId}'
              : '$locationName (#${visit.locationId})'),
      line(VisitCopy.status, visitStatus(visit.status)),
      line(VisitCopy.created, '${visit.localCreatedAt}'),
      if (visit.closedAt case final closed?)
        line(VisitCopy.closed, '${DateTime.parse(closed).toLocal()}'),
      if (visit.complaint case final complaint?)
        line(VisitCopy.complaint, complaint),
      if (visit.resultSummary case final result?)
        line(VisitCopy.result, result),
      if (visit.pendingItemsReason case final reason?)
        line(VisitCopy.pendingReason, reason),
      if (visit.cancellationReason case final reason?)
        line(VisitCopy.cancellationReason, reason),
      if (visit.transferReason case final reason?)
        line(VisitCopy.transferReason, reason),
      if (visit.previousVisitId case final id?)
        link(VisitCopy.previousVisit, id),
      for (final id in visit.nextVisitIds) link(VisitCopy.nextVisit, id),
      for (final handover in visit.handovers ?? const <VisitHandover>[])
        line(
          handover.kind == 'pickup' ? VisitCopy.pickup : VisitCopy.dropoff,
          [
            handover.personName,
            if (handover.personPhone case final phone?) phone,
            '${DateTime.parse(handover.createdAt).toLocal()}',
          ].join(' · '),
        ),
      if (maintenance != null)
        MaintenancePanel(
          key: ValueKey(visit.id),
          createController: () => maintenance(visit.id),
          mileage: visit.odometerKm,
          canCreate: false,
          canUpdateOperation: false,
          canUpdateChecklist: false,
          writable: false,
        ),
      VisitTimeline(controller: controller.timeline, visitId: visit.id),
    ]);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final section = controller.section;
          final visitsAllowed = permits(HistorySection.visits);
          final associationsAllowed = permits(HistorySection.associations);
          final error = switch (controller.error) {
            HistoryError.expired => VisitCopy.expired,
            HistoryError.forbidden => VisitCopy.forbidden,
            HistoryError.notFound => VisitCopy.notFound,
            HistoryError.invalid => VisitCopy.invalid,
            HistoryError.unavailable => VisitCopy.unavailable,
            null => null,
          };
          final row = controller.opened;
          final visit = controller.detail;
          return Scaffold(
            appBar: AppBar(title: Text(serviceHistoryTitle(context))),
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (!visitsAllowed && !associationsAllowed)
                      Text(copy(VisitCopy.forbidden))
                    else ...[
                      Text(widget.subjectName),
                      if (controller.loading) const LinearProgressIndicator(),
                      if (error != null)
                        Semantics(liveRegion: true, child: Text(copy(error))),
                      if (row != null && visitsAllowed) ...[
                        TextButton(
                          onPressed: controller.backToList,
                          child: Text(copy(VisitCopy.back)),
                        ),
                        if (visit != null) detail(row, visit),
                      ] else ...[
                        Wrap(children: [
                          if (visitsAllowed)
                            TextButton(
                              onPressed: () => switchTo(HistorySection.visits),
                              child: Text(copy(VisitCopy.visits)),
                            ),
                          if (associationsAllowed)
                            TextButton(
                              onPressed: () =>
                                  switchTo(HistorySection.associations),
                              child: Text(text(
                                  'Vehicle associations',
                                  'Araç ilişkileri',
                                  'Asociaciones de vehículos')),
                            ),
                        ]),
                        if (section != null && permits(section)) ...[
                          filters(section),
                          if (section == HistorySection.visits)
                            for (final item in controller.visits)
                              ListTile(
                                title: Text(reference(item.reference)),
                                subtitle: Text(
                                    '${item.locationName} (#${item.visit.locationId})'
                                    ' · ${visitStatus(item.visit.status)} · ${item.visit.localCreatedAt}'),
                                onTap: controller.loading
                                    ? null
                                    : () => controller.open(item),
                              )
                          else
                            for (final item in controller.associations)
                              ListTile(
                                title: Text(reference(item.reference)),
                                subtitle: Text('${item.validFrom.toLocal()} → '
                                    '${item.validTo?.toLocal() ?? text('Current', 'Güncel', 'Actual')}'),
                              ),
                          if (!controller.loading &&
                              error == null &&
                              (section == HistorySection.visits
                                  ? controller.visits.isEmpty
                                  : controller.associations.isEmpty))
                            Text(copy(VisitCopy.empty)),
                          Wrap(children: [
                            TextButton(
                              onPressed:
                                  controller.offset == 0 || controller.loading
                                      ? null
                                      : controller.previousPage,
                              child: Text(copy(VisitCopy.previous)),
                            ),
                            TextButton(
                              onPressed:
                                  !controller.canNext || controller.loading
                                      ? null
                                      : controller.nextPage,
                              child: Text(copy(VisitCopy.next)),
                            ),
                          ]),
                        ],
                      ],
                    ],
                  ]),
            ),
          );
        },
      );
}
