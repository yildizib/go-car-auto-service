import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import '../core/api_contract.dart';
import '../core/staff_auth.dart';

/// One dedicated client per service instance; never follows credential redirects.
class StaffHttpTransport implements StaffAuthTransport {
  StaffHttpTransport(this._base,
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
                (_base.host == 'localhost' ||
                    _base.host == '127.0.0.1' ||
                    _base.host == '::1')))) {
      throw ArgumentError('An HTTPS service origin is required');
    }
  }
  final Uri _base;
  final http.Client _client;
  void close() => _client.close();
  @override
  Future<Map<String, Object?>> send(String method, String path,
      {Map<String, Object?>? body, String? bearer}) async {
    const operations = {
      'POST /api/v1/staff/sessions/sign-in',
      'POST /api/v1/staff/sessions/refresh',
      'POST /api/v1/staff/sessions/password',
      'POST /api/v1/staff/sessions/sign-out',
      'GET /api/v1/staff/sessions/current'
    };
    final contextRead = method == 'GET' &&
        (path == '/api/v1/staff/context/tenants' ||
            RegExp(r'^/api/v1/staff/context/tenants/[1-9][0-9]*/locations$')
                .hasMatch(path));
    final contextSelect =
        method == 'POST' && path == '/api/v1/staff/context/selection';
    if (!operations.contains('$method $path') &&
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
