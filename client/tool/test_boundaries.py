#!/usr/bin/env python3
"""Regression tests for the layer-checker's directive lexer."""
import tempfile
import unittest
from pathlib import Path
from check_boundaries import check, directive_uris


class DirectiveTests(unittest.TestCase):
    def test_comments_and_strings_do_not_create_directives(self):
        code = '''// import '../service/fake.dart';
        /* outer /* nested */ comment */
        final example = "import '../service/fake.dart';";
        import '../ui_service/shell.dart';
        '''
        self.assertEqual(list(directive_uris(code)), ['../ui_service/shell.dart'])

    def test_conditional_export_checks_every_uri(self):
        code = "export 'local.dart' if (dart.library.io) 'package:go_electric_client/service/other.dart';"
        self.assertEqual(list(directive_uris(code)), ['local.dart', 'package:go_electric_client/service/other.dart'])

    def test_forbidden_relative_package_and_conditional_dependencies(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as directory:
            root = Path(directory)
            ui = root / 'ui'
            ui.mkdir()
            fixture = ui / 'fixture.dart'
            for directive in [
                "import '../service/session_service.dart';",
                "export 'package:go_electric_client/facade/session_facade.dart';",
                "import '../ui_service/shell_controller.dart' if (dart.library.io) '../service/session_service.dart';",
            ]:
                fixture.write_text(directive)
                self.assertTrue(check(root), directive)

    def test_composition_and_external_package_bypasses(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as directory:
            root = Path(directory)
            (root / 'ui').mkdir()
            (root / 'bootstrap.dart').write_text("import 'ui/shell.dart';")
            (root / 'main.dart').write_text("import 'bootstrap.dart';")
            self.assertEqual(check(root), [])
            (root / 'main.dart').write_text("import 'service/session_service.dart';")
            self.assertTrue(check(root))
            (root / 'main.dart').write_text("import 'bootstrap.dart';")
            (root / 'ui' / 'shell.dart').write_text("import 'package:unapproved/reexport.dart';")
            self.assertTrue(check(root))
            (root / 'extra.dart').write_text("import 'service/session_service.dart';")
            self.assertTrue(check(root))

    def test_escaped_uri_is_rejected(self):
        with self.assertRaises(ValueError):
            list(directive_uris("import '../serv\\u0069ce/hidden.dart';"))

    def test_network_and_secure_storage_packages_are_facade_only(self):
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as directory:
            root = Path(directory)
            (root / 'facade').mkdir()
            (root / 'ui').mkdir()
            facade = root / 'facade' / 'transport.dart'
            ui = root / 'ui' / 'screen.dart'
            for uri in ('package:http/http.dart',
                        'package:flutter_secure_storage/flutter_secure_storage.dart'):
                facade.write_text(f"import '{uri}';")
                ui.write_text(f"import '{uri}';")
                self.assertEqual(len(check(root)), 1)
                ui.unlink()
                self.assertEqual(check(root), [])


if __name__ == '__main__':
    unittest.main()
