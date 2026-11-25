import 'package:material_ui/material_ui.dart';
import '../ui_service/staff_context_controller.dart';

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
          return ListView(children: [
            Text(state == StaffContextView.tenant
                ? 'Choose tenant'
                : 'Choose location'),
            for (final option in options)
              ListTile(
                  title: Text(option.name),
                  onTap: () => state == StaffContextView.tenant
                      ? controller.chooseTenant(option)
                      : controller.chooseLocation(option)),
          ]);
        }
        final message = switch (state) {
          StaffContextView.empty => 'No available locations or tenants',
          StaffContextView.forbidden => 'Selection no longer available',
          StaffContextView.unauthorized => 'Session expired or revoked',
          StaffContextView.network => 'Network unavailable',
          _ => 'Unable to load selection'
        };
        return Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(message),
          TextButton(
              onPressed: controller.start, child: const Text('Try again'))
        ]));
      });
}
