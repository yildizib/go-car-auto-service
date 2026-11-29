import 'package:material_ui/material_ui.dart';

import '../../ui_service/platform_auth_controller.dart';
import '../localized_copy.dart';

class PlatformLogin extends StatefulWidget {
  const PlatformLogin({super.key, required this.controller});
  final PlatformAuthController controller;
  @override
  State<PlatformLogin> createState() => _PlatformLoginState();
}

class _PlatformLoginState extends State<PlatformLogin> {
  final login = TextEditingController(),
      password = TextEditingController(),
      code = TextEditingController();
  @override
  void dispose() {
    login.dispose();
    password.dispose();
    code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) => Scaffold(
        appBar: AppBar(title: Text(copy(context, Copy.platformAdmin))),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: SingleChildScrollView(
                child: Padding(
              padding: const EdgeInsets.all(24),
              child: switch (widget.controller.state) {
                PlatformAuthState.loading => const CircularProgressIndicator(),
                PlatformAuthState.authenticated =>
                  Text(copy(context, Copy.platformReady)),
                PlatformAuthState.challenge => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: code,
                        textInputAction: TextInputAction.done,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(
                            labelText: copy(context, Copy.authCode)),
                      ),
                      ElevatedButton(
                        onPressed: () => widget.controller.verify(code.text),
                        child: Text(copy(context, Copy.verify)),
                      ),
                    ],
                  ),
                PlatformAuthState.expiredOrRevoked => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Semantics(
                          liveRegion: true,
                          child: Text(copy(context, Copy.challengeExpired))),
                      TextButton(
                        onPressed: widget.controller.retry,
                        child: Text(copy(context, Copy.tryAgain)),
                      ),
                    ],
                  ),
                PlatformAuthState.failure => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Semantics(
                          liveRegion: true,
                          child: Text(copy(context, Copy.unableToSignIn))),
                      TextButton(
                        onPressed: widget.controller.retry,
                        child: Text(copy(context, Copy.tryAgain)),
                      ),
                    ],
                  ),
                PlatformAuthState.signedOut => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: login,
                        textInputAction: TextInputAction.next,
                        decoration: InputDecoration(
                            labelText: copy(context, Copy.login)),
                      ),
                      TextField(
                        controller: password,
                        textInputAction: TextInputAction.done,
                        obscureText: true,
                        decoration: InputDecoration(
                            labelText: copy(context, Copy.password)),
                      ),
                      ElevatedButton(
                        onPressed: () {
                          final secret = password.text;
                          password.clear();
                          widget.controller.begin(login.text, secret);
                        },
                        child: Text(copy(context, Copy.continueLabel)),
                      ),
                    ],
                  ),
              },
            )),
          ),
        ),
      ),
    );
  }
}
