#!/usr/bin/env python3
"""Enforce layer dependencies by lexing Dart library directives."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1] / 'lib'
ALLOWED = {
    'core': {'core'},
    'facade': {'core', 'facade'},
    'service': {'core', 'facade', 'service'},
    'ui_service': {'ui_service', 'service'},
    'ui': {'ui', 'ui_service'},
}
EXTERNAL_ALLOWED = {
    'facade': {
        'package:http/http.dart',
        'package:flutter_secure_storage/flutter_secure_storage.dart',
    },
}
ADAPTER_EXTERNAL_ALLOWED = {
    'facade/media_picker_facade.dart': {'package:image_picker/image_picker.dart'},
    'facade/visit_media_facade.dart': {'package:crypto/crypto.dart'},
}


def tokens(text):
    """Tokenize comments, strings and identifiers without interpreting Dart code."""
    i = 0
    while i < len(text):
        if text[i].isspace():
            i += 1
        elif text.startswith('//', i):
            end = text.find('\n', i + 2)
            i = len(text) if end < 0 else end + 1
        elif text.startswith('/*', i):
            i += 2
            depth = 1
            while i < len(text) and depth:
                if text.startswith('/*', i):
                    depth += 1
                    i += 2
                elif text.startswith('*/', i):
                    depth -= 1
                    i += 2
                else:
                    i += 1
            if depth:
                raise ValueError('unterminated block comment')
        elif text[i] in "'\"" or (text[i] == 'r' and i + 1 < len(text) and text[i + 1] in "'\""):
            raw = text[i] == 'r'
            if raw:
                i += 1
            quote = text[i]
            triple = text.startswith(quote * 3, i)
            delim = quote * (3 if triple else 1)
            i += len(delim)
            start = i
            while i < len(text) and not text.startswith(delim, i):
                if text[i] == '\\' and not raw:
                    i += 2
                else:
                    i += 1
            if i >= len(text):
                raise ValueError('unterminated string')
            yield ('string', text[start:i])
            i += len(delim)
        elif text[i].isalpha() or text[i] in '_$':
            start = i
            i += 1
            while i < len(text) and (text[i].isalnum() or text[i] in '_$'):
                i += 1
            yield ('word', text[start:i])
        else:
            yield ('symbol', text[i])
            i += 1


def directive_uris(text):
    """Extract every URI from imports, exports and parts, including conditionals."""
    stream = iter(tokens(text))
    for kind, value in stream:
        if kind != 'word' or value not in {'import', 'export', 'part'}:
            continue
        directive = []
        for token in stream:
            if token == ('symbol', ';'):
                break
            directive.append(token)
        else:
            raise ValueError('unterminated directive')
        # `part of library_name` has no URI; a URI form still needs checking.
        for token_kind, uri in directive:
            if token_kind == 'string':
                if '\\' in uri or '$' in uri or '%' in uri:
                    raise ValueError('escaped, interpolated or encoded directive URI')
                yield uri


def check(root=ROOT):
    errors = []
    for file in root.rglob('*.dart'):
        relative = file.relative_to(root)
        source = relative.parts[0]
        if len(relative.parts) == 1:
            if source not in {'bootstrap.dart', 'main.dart', 'main_platform.dart'}:
                errors.append(f'{relative}: unknown root composition file')
                continue
        elif source not in ALLOWED:
            errors.append(f'{relative}: unknown layer')
            continue
        try:
            for uri in directive_uris(file.read_text()):
                if uri.startswith('package:go_electric_client/'):
                    target = (root / uri.split('/', 1)[1]).resolve()
                elif not uri.startswith(('dart:', 'package:')):
                    target = (file.parent / uri).resolve()
                elif uri.startswith('dart:'):
                    continue
                elif uri.startswith(('package:flutter/', 'package:material_ui/')) and source in {'ui', 'ui_service', 'bootstrap.dart'}:
                    continue
                elif (uri in EXTERNAL_ALLOWED.get(source, set()) or
                      uri in ADAPTER_EXTERNAL_ALLOWED.get(relative.as_posix(), set())):
                    continue
                else:
                    errors.append(f'{relative}: unapproved package dependency {uri}')
                    continue
                try:
                    target_relative = target.relative_to(root.resolve())
                    target_layer = target_relative.parts[0]
                except (ValueError, IndexError):
                    errors.append(f'{relative}: directive escapes lib: {uri}')
                    continue
                if source in {'main.dart', 'main_platform.dart'}:
                    permitted = target_relative.as_posix() == 'bootstrap.dart'
                elif source == 'bootstrap.dart':
                    permitted = target_layer in ALLOWED
                else:
                    permitted = target_layer in ALLOWED[source]
                if not permitted:
                    errors.append(f'{relative}: forbidden dependency {uri}')
        except ValueError as error:
            errors.append(f'{relative}: {error}')
    return errors


if __name__ == '__main__':
    errors = check()
    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    print('Layer boundary check passed')
