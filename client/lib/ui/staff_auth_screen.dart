import 'package:material_ui/material_ui.dart';

import '../ui_service/staff_auth_controller.dart';
import 'localized_copy.dart';

class StaffAuthScreen extends StatefulWidget {
  const StaffAuthScreen({super.key, required this.controller});
  final StaffAuthController controller;
  @override
  State<StaffAuthScreen> createState() => _StaffAuthScreenState();
}

class _StaffAuthScreenState extends State<StaffAuthScreen> {
  final _login = TextEditingController();
  final _password = TextEditingController();
  @override
  void dispose() {
    _login.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) {
          final state = widget.controller.state;
          final changing = widget.controller.requiresChange;
          final message = switch (state) {
            StaffAuthView.invalid => copy(context, Copy.invalidCredentials),
            StaffAuthView.expired => copy(context, Copy.temporaryExpired),
            StaffAuthView.revoked => copy(context, Copy.sessionExpired),
            StaffAuthView.network => copy(context, Copy.networkUnavailable),
            StaffAuthView.error => copy(context, Copy.unableToSignIn),
            _ => null,
          };
          return Scaffold(
            body: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: SingleChildScrollView(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (state == StaffAuthView.loading)
                          const CircularProgressIndicator()
                        else if (state == StaffAuthView.ready)
                          Text(copy(context, Copy.signedIn))
                        else ...[
                          Text(
                            changing
                                ? copy(context, Copy.changeTemporaryPassword)
                                : copy(context, Copy.staffSignIn),
                          ),
                          if (!changing)
                            TextField(
                              controller: _login,
                              textInputAction: TextInputAction.next,
                              decoration: InputDecoration(
                                labelText: copy(context, Copy.login),
                              ),
                            ),
                          TextField(
                            controller: _password,
                            textInputAction: TextInputAction.done,
                            obscureText: true,
                            decoration: InputDecoration(
                              labelText: changing
                                  ? copy(context, Copy.newPassword)
                                  : copy(context, Copy.password),
                            ),
                          ),
                          if (message != null)
                            Semantics(liveRegion: true, child: Text(message)),
                          FilledButton(
                            onPressed: () async {
                              final password = _password.text;
                              _password.clear();
                              if (changing) {
                                await widget.controller
                                    .changePassword(password);
                              } else {
                                await widget.controller.signIn(
                                  _login.text,
                                  password,
                                );
                              }
                            },
                            child: Text(
                              changing
                                  ? copy(context, Copy.changePassword)
                                  : copy(context, Copy.signIn),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      );
}
