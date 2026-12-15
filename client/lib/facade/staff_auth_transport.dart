import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../core/api_contract.dart';
import '../core/staff_auth.dart';
import '../core/tenant_trash.dart';
import '../core/visit_media.dart';

/// One dedicated client per service instance; never follows credential redirects.
class StaffHttpTransport implements StaffAuthTransport {
  StaffHttpTransport(
    this._base, {
    http.Client? client,
    bool allowInsecureLoopback = false,
  }) : _client = client ?? http.Client() {
    if (!_base.hasAuthority ||
        _base.host.isEmpty ||
        _base.userInfo.isNotEmpty ||
        _base.hasQuery ||
        _base.hasFragment ||
        !(_base.scheme == 'https' ||
            (allowInsecureLoopback &&
                _base.scheme == 'http' &&
                (_base.host == 'localhost' ||
                    _base.host == '127.0.0.1' ||
                    _base.host == '::1')))) {
      throw ArgumentError('An HTTPS service origin is required');
    }
  }
  final Uri _base;
  final http.Client _client;
  void close() => _client.close();

  Future<Map<String, Object?>> sendVisit(
    String method,
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
    Map<String, Object?>? body,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list = uri.path == '/api/v1/visits';
    final detail = RegExp(r'^/api/v1/visits/[1-9][0-9]*$').hasMatch(uri.path);
    final lifecycle = RegExp(
      r'^/api/v1/visits/[1-9][0-9]*/(?:close|cancel|transfer|amend(?:/preview)?)$',
    ).hasMatch(uri.path);
    final timelineList =
        RegExp(r'^/api/v1/visits/[1-9][0-9]*/timeline$').hasMatch(uri.path);
    final timelineDetail = RegExp(
      r'^/api/v1/visits/[1-9][0-9]*/timeline/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$',
    ).hasMatch(uri.path);
    if (uri.hasAuthority ||
        uri.hasScheme ||
        uri.hasFragment ||
        !((method == 'GET' &&
                (list ||
                    timelineList ||
                    ((detail || timelineDetail) && !uri.hasQuery))) ||
            (method == 'PATCH' && detail && !uri.hasQuery) ||
            (method == 'POST' && lifecycle && !uri.hasQuery))) {
      throw ArgumentError('Invalid API operation');
    }
    return _send(
      method,
      path,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
      body: body,
    );
  }

  Future<Uint8List> sendVisitMedia({
    required String method,
    required String visitId,
    String? linkId,
    String? operationId,
    String? freeTitle,
    required String bearer,
    required String tenantId,
    required String locationId,
    Uint8List? image,
    String? key,
  }) async {
    DecimalId(visitId);
    DecimalId(tenantId);
    DecimalId(locationId);
    if (linkId != null) DecimalId(linkId);
    if (operationId != null) DecimalId(operationId);
    if (freeTitle != null &&
        (operationId != null ||
            method != 'POST' ||
            freeTitle.trim().isEmpty ||
            freeTitle.runes.length > 120 ||
            freeTitle.contains('\u0000'))) {
      throw ArgumentError('Invalid photo-only operation');
    }
    if (!((method == 'GET' && image == null && key == null) ||
        (method == 'POST' &&
            linkId == null &&
            image != null &&
            key != null &&
            RegExp(
              r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
            ).hasMatch(key)))) {
      throw ArgumentError('Invalid media operation');
    }
    final path = '/api/v1/visits/$visitId/media'
        '${freeTitle == null ? '' : '/free-operation'}'
        '${operationId == null ? '' : '/operations/$operationId'}'
        '${linkId == null ? '' : '/$linkId/content'}';
    try {
      final request = http.Request(method, _base.resolve(path))
        ..followRedirects = false
        ..headers[HttpHeaders.authorizationHeader] = 'Bearer $bearer'
        ..headers['X-Tenant-Id'] = tenantId
        ..headers['X-Location-Id'] = locationId
        ..headers[HttpHeaders.acceptHeader] =
            linkId == null ? 'application/json' : 'image/jpeg, image/png';
      if (image != null) {
        request.headers[HttpHeaders.contentTypeHeader] = imageMime(image);
        request.headers['Idempotency-Key'] = key!;
        if (freeTitle != null) {
          request.headers['X-Operation-Title'] = Uri.encodeComponent(freeTitle);
        }
        request.bodyBytes = image;
      }
      final response =
          await _client.send(request).timeout(const Duration(seconds: 15));
      final limit = response.statusCode >= 200 &&
              response.statusCode < 300 &&
              linkId != null
          ? maxVisitMediaBytes
          : 1024 * 1024;
      final bytes = BytesBuilder(copy: false);
      await for (final chunk in response.stream.timeout(
        const Duration(seconds: 15),
      )) {
        if (bytes.length + chunk.length > limit) {
          throw const StaffProtocolException();
        }
        bytes.add(chunk);
      }
      final result = bytes.takeBytes();
      if (response.statusCode < 200 || response.statusCode >= 300) {
        ApiFailure error;
        try {
          error = ApiFailure.fromJson(jsonDecode(utf8.decode(result)));
        } on FormatException {
          throw const StaffProtocolException();
        }
        if (error.statusCode != response.statusCode) {
          throw const StaffProtocolException();
        }
        throw error;
      }
      if (linkId != null) {
        final type = response.headers['content-type']
            ?.split(';')
            .first
            .trim()
            .toLowerCase();
        if (type != imageMime(result)) throw const StaffProtocolException();
      }
      return result;
    } on SocketException {
      throw const StaffNetworkException();
    } on TlsException {
      throw const StaffNetworkException();
    } on HttpException {
      throw const StaffNetworkException();
    } on http.ClientException {
      throw const StaffNetworkException();
    } on TimeoutException {
      throw const StaffNetworkException();
    }
  }

  Future<Map<String, Object?>> changeOperationMedia({
    required String visitId,
    required String operationId,
    required String bearer,
    required String tenantId,
    required String locationId,
    required String linkId,
    String? version,
  }) {
    final visit = DecimalId(visitId).value;
    final operation = DecimalId(operationId).value;
    final link = DecimalId(linkId).value;
    DecimalId(tenantId);
    DecimalId(locationId);
    return _send(
      'POST',
      '/api/v1/visits/$visit/media/operations/$operation'
          '${version == null ? '/link' : '/$link/void'}',
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
      body: version == null
          ? {'sourceLinkId': link}
          : {'version': DecimalId(version).value},
    );
  }

  Future<Map<String, Object?>> sendIntake(
    String method,
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
    Map<String, Object?>? body,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final resolution = RegExp(
      r'^/api/v1/intake/preview\?customerId=([1-9][0-9]{0,18})&vehicleId=([1-9][0-9]{0,18})$',
    ).firstMatch(path);
    if (resolution != null) {
      DecimalId(resolution.group(1)!);
      DecimalId(resolution.group(2)!);
    }
    final capture = RegExp(r'^/api/v1/intake/([1-9][0-9]{0,18})/captures$')
        .firstMatch(path);
    if (capture != null) DecimalId(capture.group(1)!);
    final allowed = method == 'POST' &&
            (path == '/api/v1/intake' || capture != null) ||
        method == 'GET' && resolution != null ||
        method == 'GET' &&
            RegExp(r'^/api/v1/intake/appointments/[1-9][0-9]{0,18}/preview$')
                .hasMatch(path);
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
      body: body,
    );
  }

  @override
  Future<Map<String, Object?>> send(
    String method,
    String path, {
    Map<String, Object?>? body,
    String? bearer,
  }) async {
    return _send(method, path, body: body, bearer: bearer);
  }

  Future<Map<String, Object?>> sendTenantUsers(
    String method,
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
    Map<String, Object?>? body,
  }) {
    final id = RegExp(r'^[1-9][0-9]*$');
    if (!id.hasMatch(tenantId) || !id.hasMatch(locationId)) {
      throw ArgumentError('Invalid selection');
    }
    final allowed = method == 'GET' &&
            RegExp(
              r'^/api/v1/staff/users(?:\?limit=25&offset=(?:0|[1-9][0-9]*))?$',
            ).hasMatch(path) ||
        method == 'GET' &&
            RegExp(r'^/api/v1/staff/users/[1-9][0-9]*$').hasMatch(path) ||
        method == 'GET' && path == '/api/v1/staff/users/options' ||
        method == 'PATCH' &&
            RegExp(r'^/api/v1/staff/users/[1-9][0-9]*$').hasMatch(path) ||
        method == 'POST' &&
            RegExp(r'^/api/v1/staff/users(?:/[1-9][0-9]*/credentials)?$')
                .hasMatch(path) ||
        method == 'PUT' &&
            RegExp(
              r'^/api/v1/staff/users/[1-9][0-9]*/assignments/(?:role|location)/[1-9][0-9]*$',
            ).hasMatch(path);
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      bearer: bearer,
      body: body,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendTemplate(
    String method,
    String path, {
    required String tenantId,
    required String locationId,
    required String bearer,
    Map<String, Object?>? body,
  }) {
    if (!RegExp(r'^[1-9][0-9]{0,18}$').hasMatch(tenantId) ||
        !RegExp(r'^[1-9][0-9]{0,18}$').hasMatch(locationId)) {
      throw ArgumentError('Invalid selection');
    }
    final uri = Uri.parse(path);
    if (uri.hasAuthority ||
        uri.hasScheme ||
        uri.hasFragment ||
        (uri.hasQuery &&
            (method != 'GET' ||
                !RegExp(r'^limit=25&offset=(0|[1-9][0-9]{0,6})$')
                    .hasMatch(uri.query)))) {
      throw ArgumentError('Invalid API operation');
    }
    final valid = switch (method) {
      'GET' => RegExp(
          r'^/api/v1/templates(?:/published(?:/[1-9][0-9]*)?|/revisions/[1-9][0-9]*|/[1-9][0-9]*/revisions)?$',
        ).hasMatch(uri.path),
      'POST' => RegExp(
          r'^/api/v1/templates(?:|/[1-9][0-9]*/revisions|/revisions/[1-9][0-9]*/(?:publish|delete))$',
        ).hasMatch(uri.path),
      'PATCH' => RegExp(
          r'^/api/v1/templates/revisions/[1-9][0-9]*$',
        ).hasMatch(uri.path),
      _ => false,
    };
    if (!valid) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      body: body,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
      responseLimit: 4 * 1024 * 1024,
    );
  }

  Future<Map<String, Object?>> sendTrash(
    TrashKind kind, {
    required String bearer,
    required String tenantId,
    required String locationId,
    String? id,
    String? version,
    int offset = 0,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final base = '/api/v1/trash/${kind.path}';
    if (id == null && version != null || offset < 0 || offset > 1000000) {
      throw ArgumentError('Invalid trash operation');
    }
    final path = id == null
        ? '$base?limit=25&offset=$offset'
        : '$base/${DecimalId(id).value}';
    return _send(
      version == null ? 'GET' : 'POST',
      version == null ? path : '$path/restore',
      body: version == null ? null : {'version': DecimalId(version).value},
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendAudit(
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list = uri.path == '/api/v1/audit';
    final detail =
        RegExp(r'^/api/v1/audit/[1-9][0-9]{0,18}$').hasMatch(uri.path);
    const allowed = {
      'actorId',
      'from',
      'to',
      'locationId',
      'subjectType',
      'subjectId',
      'action',
      'reason',
      'before',
      'after',
      'requestId',
      'limit',
      'offset',
    };
    if (uri.hasScheme ||
        uri.hasAuthority ||
        uri.hasFragment ||
        (!list && !detail) ||
        (detail && uri.hasQuery) ||
        uri.queryParametersAll.entries.any(
          (entry) => !allowed.contains(entry.key) || entry.value.length != 1,
        )) {
      throw ArgumentError('Invalid API operation');
    }
    return _send(
      'GET',
      path,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
      responseLimit: 4 * 1024 * 1024,
    );
  }

  Future<Map<String, Object?>> sendHistory(
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final match = RegExp(
      r'^/api/v1/(customers|vehicles)/([1-9][0-9]*)/history/(visits|associations)$',
    ).firstMatch(uri.path);
    final allowed = {
      'limit',
      'offset',
      if (match?.group(3) == 'visits') ...[
        'locationId',
        'status',
        'from',
        'to',
      ] else
        'state',
    };
    if (uri.hasScheme ||
        uri.hasAuthority ||
        uri.hasFragment ||
        match == null ||
        uri.queryParametersAll.entries.any(
          (entry) => !allowed.contains(entry.key) || entry.value.length != 1,
        )) {
      throw ArgumentError('Invalid API operation');
    }
    DecimalId(match.group(2)!);
    return _send(
      'GET',
      path,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendCustomer(
    String method,
    String path, {
    Map<String, Object?>? body,
    required String bearer,
    required String tenantId,
    required String locationId,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list = uri.path == '/api/v1/customers' ||
        uri.path == '/api/v1/customers/suggestions';
    final detail =
        RegExp(r'^/api/v1/customers/[1-9][0-9]*$').hasMatch(uri.path);
    final contacts =
        RegExp(r'^/api/v1/customers/[1-9][0-9]*/contacts$').hasMatch(uri.path);
    final contact = RegExp(
      r'^/api/v1/customers/[1-9][0-9]*/contacts/[1-9][0-9]*$',
    ).hasMatch(uri.path);
    final allowed = !uri.hasAuthority &&
        !uri.hasScheme &&
        !uri.hasFragment &&
        ((method == 'GET' && (list || detail) && (!detail || !uri.hasQuery)) ||
            (method == 'POST' &&
                !uri.hasQuery &&
                (uri.path == '/api/v1/customers' || contacts)) ||
            (method == 'PATCH' && !uri.hasQuery && (detail || contact)));
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      body: body,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendVehicle(
    String method,
    String path, {
    Map<String, Object?>? body,
    required String bearer,
    required String tenantId,
    required String locationId,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list = uri.path == '/api/v1/vehicles';
    final detail = RegExp(r'^/api/v1/vehicles/[1-9][0-9]*$').hasMatch(uri.path);
    final association =
        RegExp(r'^/api/v1/vehicles/[1-9][0-9]*/customer$').hasMatch(uri.path);
    final amendment = RegExp(
      r'^/api/v1/vehicles/[1-9][0-9]*/amend(?:/preview)?$',
    ).hasMatch(uri.path);
    final allowed = !uri.hasAuthority &&
        !uri.hasScheme &&
        !uri.hasFragment &&
        ((method == 'GET' && (list || detail) && (list || !uri.hasQuery)) ||
            (method == 'POST' &&
                !uri.hasQuery &&
                (list || association || amendment)) ||
            (method == 'PATCH' && !uri.hasQuery && detail));
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      body: body,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendAppointment(
    String method,
    String path, {
    Map<String, Object?>? body,
    required String bearer,
    required String tenantId,
    required String locationId,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list = uri.path == '/api/v1/appointments';
    final detail =
        RegExp(r'^/api/v1/appointments/[1-9][0-9]*$').hasMatch(uri.path);
    final cancel =
        RegExp(r'^/api/v1/appointments/[1-9][0-9]*/cancel$').hasMatch(uri.path);
    final allowed = !uri.hasAuthority &&
        !uri.hasScheme &&
        !uri.hasFragment &&
        ((method == 'GET' && (list || detail) && (list || !uri.hasQuery)) ||
            (method == 'POST' && !uri.hasQuery && (list || cancel)) ||
            (method == 'PATCH' && !uri.hasQuery && detail));
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      body: body,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> sendAdministration(
    String method,
    String path, {
    required String bearer,
    required String tenantId,
    required String locationId,
    Map<String, Object?>? body,
  }) {
    DecimalId(tenantId);
    DecimalId(locationId);
    const base = '/api/v1/staff/administration';
    final allowed = switch (method) {
      'GET' => RegExp(
          '^$base/(?:access|roles(?:/catalog|/[1-9][0-9]*(?:/permissions)?)?|locations(?:/[1-9][0-9]*)?|settings)\$',
        ).hasMatch(path),
      'POST' => path == '$base/roles' || path == '$base/locations',
      'PATCH' => RegExp(
          '^$base/(?:(?:roles|locations)/[1-9][0-9]*|settings)\$',
        ).hasMatch(path),
      'PUT' => RegExp(
          '^$base/roles/[1-9][0-9]*/permissions/[a-z]+(?:\\.[a-z_]+)+\$',
        ).hasMatch(path),
      _ => false,
    };
    if (!allowed) throw ArgumentError('Invalid API operation');
    return _send(
      method,
      path,
      body: body,
      bearer: bearer,
      tenantId: tenantId,
      locationId: locationId,
    );
  }

  Future<Map<String, Object?>> _send(
    String method,
    String path, {
    Map<String, Object?>? body,
    String? bearer,
    String? tenantId,
    String? locationId,
    int responseLimit = 65536,
  }) async {
    const operations = {
      'POST /api/v1/staff/sessions/sign-in',
      'POST /api/v1/staff/sessions/refresh',
      'POST /api/v1/staff/sessions/password',
      'POST /api/v1/staff/sessions/sign-out',
      'GET /api/v1/staff/sessions/current',
    };
    final contextRead = method == 'GET' &&
        (path == '/api/v1/staff/context/tenants' ||
            RegExp(r'^/api/v1/staff/context/tenants/[1-9][0-9]*/locations$')
                .hasMatch(path));
    final contextSelect =
        method == 'POST' && path == '/api/v1/staff/context/selection';
    if (tenantId == null &&
        !operations.contains('$method $path') &&
        !contextRead &&
        !contextSelect) {
      throw ArgumentError('Invalid API operation');
    }
    try {
      final request = http.Request(method, _base.resolve(path));
      request.followRedirects = false;
      request.headers[HttpHeaders.acceptHeader] = 'application/json';
      if (bearer != null) {
        request.headers[HttpHeaders.authorizationHeader] = 'Bearer $bearer';
      }
      if (tenantId != null && locationId != null) {
        request.headers['X-Tenant-Id'] = tenantId;
        request.headers['X-Location-Id'] = locationId;
      }
      if (body != null) {
        request.headers[HttpHeaders.contentTypeHeader] = 'application/json';
        request.body = jsonEncode(body);
      }
      final response =
          await _client.send(request).timeout(const Duration(seconds: 15));
      final bytes = <int>[];
      await for (final chunk in response.stream.timeout(
        const Duration(seconds: 15),
      )) {
        bytes.addAll(chunk);
        if (bytes.length > responseLimit) {
          throw const StaffProtocolException();
        }
      }
      Object? decoded;
      try {
        decoded = jsonDecode(utf8.decode(bytes));
      } on FormatException {
        throw const StaffProtocolException();
      }
      if (response.statusCode < 200 || response.statusCode >= 300) {
        ApiFailure error;
        try {
          error = ApiFailure.fromJson(decoded);
        } on FormatException {
          throw const StaffProtocolException();
        }
        if (error.statusCode != response.statusCode) {
          throw const StaffProtocolException();
        }
        throw error;
      }
      if (decoded is! Map<String, dynamic>) {
        throw const StaffProtocolException();
      }
      return Map<String, Object?>.from(decoded);
    } on SocketException {
      throw const StaffNetworkException();
    } on TlsException {
      throw const StaffNetworkException();
    } on HttpException {
      throw const StaffNetworkException();
    } on http.ClientException {
      throw const StaffNetworkException();
    } on TimeoutException {
      throw const StaffNetworkException();
    }
  }
}
