import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import '../core/api_contract.dart';
import '../core/staff_auth.dart';

class MaintenanceOperationTransport {
  MaintenanceOperationTransport(this._base,
      {http.Client? client, bool allowInsecureLoopback = false})
      : _client = client ?? http.Client() {
    if (!_base.hasAuthority ||
        _base.host.isEmpty ||
        _base.userInfo.isNotEmpty ||
        _base.hasQuery ||
        _base.hasFragment ||
        !(_base.scheme == 'https' ||
            (allowInsecureLoopback &&
                _base.scheme == 'http' &&
                {'localhost', '127.0.0.1', '::1'}.contains(_base.host)))) {
      throw ArgumentError('An HTTPS service origin is required');
    }
  }
  final Uri _base;
  final http.Client _client;
  void close() => _client.close();

  Future<Map<String, Object?>> send(String method, String path,
      {required String bearer,
      required String tenantId,
      required String locationId,
      Map<String, Object?>? body}) async {
    DecimalId(tenantId);
    DecimalId(locationId);
    final uri = Uri.parse(path);
    final list =
        RegExp(r'^/api/v1/visits/[1-9][0-9]*/operations$').hasMatch(uri.path);
    final detail =
        RegExp(r'^/api/v1/visits/[1-9][0-9]*/operations/[1-9][0-9]*$')
            .hasMatch(uri.path);
    final operationVoid =
        RegExp(r'^/api/v1/visits/[1-9][0-9]*/operations/[1-9][0-9]*/void$')
            .hasMatch(uri.path);
    final item = RegExp(
            r'^/api/v1/visits/[1-9][0-9]*/operations/[1-9][0-9]*/items/[1-9][0-9]*$')
        .hasMatch(uri.path);
    final partPath = RegExp(
            r'^/api/v1/visits/[1-9][0-9]*/operations/[1-9][0-9]*/parts(?:/[1-9][0-9]*(/void)?)?$')
        .firstMatch(uri.path);
    final partList = partPath != null && uri.path.endsWith('/parts');
    final partVoid = partPath?.group(1) != null;
    final page = partList &&
        method == 'GET' &&
        uri.queryParametersAll.entries.every((entry) =>
            const {'limit', 'offset'}.contains(entry.key) &&
            entry.value.length == 1 &&
            RegExp(r'^(0|[1-9][0-9]{0,6})$').hasMatch(entry.value.single));
    if (uri.hasAuthority ||
        uri.hasScheme ||
        uri.hasFragment ||
        (uri.hasQuery && !page) ||
        !((method == 'GET' && (list || detail || partList)) ||
            (method == 'POST' &&
                (list || partList || partVoid || operationVoid)) ||
            (method == 'PATCH' &&
                (detail ||
                    item ||
                    (partPath != null && !partList && !partVoid))))) {
      throw ArgumentError('Invalid API operation');
    }
    try {
      final request = http.Request(method, _base.resolve(path));
      request.followRedirects = false;
      request.headers[HttpHeaders.acceptHeader] = 'application/json';
      request.headers[HttpHeaders.authorizationHeader] = 'Bearer $bearer';
      request.headers['X-Tenant-Id'] = tenantId;
      request.headers['X-Location-Id'] = locationId;
      if (body != null) {
        request.headers[HttpHeaders.contentTypeHeader] = 'application/json';
        request.body = jsonEncode(body);
      }
      final response =
          await _client.send(request).timeout(const Duration(seconds: 15));
      final bytes = <int>[];
      await for (final chunk
          in response.stream.timeout(const Duration(seconds: 15))) {
        bytes.addAll(chunk);
        if (bytes.length > 65536) throw const StaffProtocolException();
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
