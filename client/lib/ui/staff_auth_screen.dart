import 'package:material_ui/material_ui.dart';
import '../ui_service/staff_auth_controller.dart';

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
          StaffAuthView.invalid => 'Invalid credentials',
          StaffAuthView.expired => 'Temporary password expired',
          StaffAuthView.revoked => 'Session expired or revoked',
          StaffAuthView.network => 'Network unavailable',
          StaffAuthView.error => 'Unable to sign in',
          _ => null,
        };
        return Scaffold(
            body: Center(
                child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: Padding(
                        padding: const EdgeInsets.all(24),
                        child:
                            Column(mainAxisSize: MainAxisSize.min, children: [
                          if (state == StaffAuthView.loading)
                            const CircularProgressIndicator()
                          else if (state == StaffAuthView.ready)
                            const Text('Signed in')
                          else ...[
                            Text(changing
                                ? 'Change temporary password'
                                : 'Staff sign in'),
                            if (!changing)
                              TextField(
                                  controller: _login,
                                  decoration: const InputDecoration(
                                      labelText: 'Login')),
                            TextField(
                                controller: _password,
                                obscureText: true,
                                decoration: InputDecoration(
                                    labelText: changing
                                        ? 'New password'
                                        : 'Password')),
                            if (message != null) Text(message),
                            FilledButton(
                                onPressed: () async {
                                  final password = _password.text;
                                  _password.clear();
                                  if (changing) {
                                    await widget.controller
                                        .changePassword(password);
                                  } else {
                                    await widget.controller
                                        .signIn(_login.text, password);
                                  }
                                },
                                child: Text(
                                    changing ? 'Change password' : 'Sign in')),
                          ],
                        ])))));
      });
}
