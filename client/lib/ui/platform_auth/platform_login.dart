import 'package:material_ui/material_ui.dart';

import '../../ui_service/platform_auth_controller.dart';

const _copy = {
  'en': [
    'Platform administration',
    'Platform session ready.',
    'Authentication code',
    'Verify',
    'The code was invalid or the challenge expired.',
    'Try again',
    'Unable to sign in.',
    'Login',
    'Password',
    'Continue'
  ],
  'tr': [
    'Platform yönetimi',
    'Platform oturumu hazır.',
    'Doğrulama kodu',
    'Doğrula',
    'Kod geçersiz veya doğrulama süresi doldu.',
    'Tekrar dene',
    'Giriş yapılamadı.',
    'Kullanıcı adı',
    'Parola',
    'Devam et'
  ],
  'es': [
    'Administración de la plataforma',
    'Sesión de plataforma lista.',
    'Código de autenticación',
    'Verificar',
    'El código no es válido o la verificación ha caducado.',
    'Intentar de nuevo',
    'No se pudo iniciar sesión.',
    'Usuario',
    'Contraseña',
    'Continuar'
  ],
};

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
    final text =
        _copy[Localizations.localeOf(context).languageCode] ?? _copy['en']!;
    return ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) => Scaffold(
        appBar: AppBar(title: Text(text[0])),
        body: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: switch (widget.controller.state) {
                PlatformAuthState.loading => const CircularProgressIndicator(),
                PlatformAuthState.authenticated => Text(text[1]),
                PlatformAuthState.challenge => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: code,
                        keyboardType: TextInputType.number,
                        decoration: InputDecoration(labelText: text[2]),
                      ),
                      ElevatedButton(
                        onPressed: () => widget.controller.verify(code.text),
                        child: Text(text[3]),
                      ),
                    ],
                  ),
                PlatformAuthState.expiredOrRevoked => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(text[4]),
                      TextButton(
                        onPressed: widget.controller.retry,
                        child: Text(text[5]),
                      ),
                    ],
                  ),
                PlatformAuthState.failure => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(text[6]),
                      TextButton(
                        onPressed: widget.controller.retry,
                        child: Text(text[5]),
                      ),
                    ],
                  ),
                PlatformAuthState.signedOut => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextField(
                        controller: login,
                        decoration: InputDecoration(labelText: text[7]),
                      ),
                      TextField(
                        controller: password,
                        obscureText: true,
                        decoration: InputDecoration(labelText: text[8]),
                      ),
                      ElevatedButton(
                        onPressed: () {
                          final secret = password.text;
                          password.clear();
                          widget.controller.begin(login.text, secret);
                        },
                        child: Text(text[9]),
                      ),
                    ],
                  ),
              },
            ),
          ),
        ),
      ),
    );
  }
}
