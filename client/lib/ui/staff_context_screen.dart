import 'package:material_ui/material_ui.dart';

import '../ui_service/staff_context_controller.dart';
import 'localized_copy.dart';

class StaffContextScreen extends StatelessWidget {
  const StaffContextScreen({super.key, required this.controller});
  final StaffContextController controller;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final state = controller.state;
          final options = state == StaffContextView.tenant
              ? controller.tenants
              : controller.locations;
          if (state == StaffContextView.loading) {
            return const Center(child: CircularProgressIndicator());
          }
          if (state == StaffContextView.tenant ||
              state == StaffContextView.location) {
            return ListView(
              children: [
                Semantics(
                    header: true,
                    child: Text(
                      state == StaffContextView.tenant
                          ? copy(context, Copy.chooseTenant)
                          : copy(context, Copy.chooseLocation),
                    )),
                for (final option in options)
                  ListTile(
                    title: Text(option.name),
                    onTap: () => state == StaffContextView.tenant
                        ? controller.chooseTenant(option)
                        : controller.chooseLocation(option),
                  ),
              ],
            );
          }
          final message = switch (state) {
            StaffContextView.empty => copy(context, Copy.noChoices),
            StaffContextView.forbidden =>
              copy(context, Copy.selectionUnavailable),
            StaffContextView.unauthorized => copy(context, Copy.sessionExpired),
            StaffContextView.network => copy(context, Copy.networkUnavailable),
            _ => copy(context, Copy.unableToLoadSelection),
          };
          return Center(
            child: SingleChildScrollView(
                child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Semantics(liveRegion: true, child: Text(message)),
                        TextButton(
                          onPressed: controller.start,
                          child: Text(copy(context, Copy.tryAgain)),
                        ),
                      ],
                    ))),
          );
        },
      );
}
