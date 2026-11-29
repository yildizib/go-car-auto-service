import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../core/platform_auth_contract.dart';

class PlatformHttpTransport implements PlatformAuthTransport {
  PlatformHttpTransport(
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
      throw ArgumentError('An HTTPS platform service origin is required');
    }
  }
  final Uri _base;
  final http.Client _client;
  void close() => _client.close();
  @override
  Future<Map<String, Object?>> request(
    String method,
    String path, {
    Map<String, Object?>? body,
    String? bearer,
  }) async {
    const operations = {
      'POST /api/v1/platform/auth/challenge',
      'POST /api/v1/platform/auth/verify',
      'POST /api/v1/platform/auth/refresh',
      'GET /api/v1/platform/auth/me',
      'POST /api/v1/platform/auth/sign-out',
    };
    final pageMatch = RegExp(
      r'^/api/v1/platform/tenants\?limit=25&offset=(0|[1-9][0-9]{0,6})$',
    ).firstMatch(path);
    final validPage = pageMatch != null &&
        int.parse(pageMatch.group(1)!) <= 1000000 &&
        int.parse(pageMatch.group(1)!) % 25 == 0;
    final tenantOperation = (method == 'GET' &&
            (path == '/api/v1/platform/tenants' ||
                validPage ||
                RegExp(r'^/api/v1/platform/tenants/[1-9][0-9]{0,18}$')
                    .hasMatch(path))) ||
        (method == 'POST' && path == '/api/v1/platform/tenants');
    final supportList = RegExp(
            r'^/api/v1/platform/support-sessions\?limit=25&offset=(0|[1-9][0-9]{0,6})(?:&tenantId=([1-9][0-9]{0,18}))?$')
        .firstMatch(path);
    final supportPage = supportList != null &&
        int.parse(supportList.group(1)!) <= 1000000 &&
        int.parse(supportList.group(1)!) % 25 == 0;
    final supportOperation = (method == 'GET' && supportPage) ||
        (method == 'POST' && path == '/api/v1/platform/support-sessions') ||
        (method == 'POST' &&
            RegExp(r'^/api/v1/platform/support-sessions/[1-9][0-9]{0,18}/end$')
                .hasMatch(path)) ||
        (method == 'GET' &&
            RegExp(r'^/api/v1/platform/support-sessions/[1-9][0-9]{0,18}/summary$')
                .hasMatch(path));
    if (!operations.contains('$method $path') &&
        !tenantOperation &&
        !supportOperation) {
      throw ArgumentError('Invalid platform API operation');
    }
    try {
      final req = http.Request(method, _base.resolve(path))
        ..followRedirects = false;
      req.headers[HttpHeaders.acceptHeader] = 'application/json';
      if (bearer != null) {
        req.headers[HttpHeaders.authorizationHeader] = 'Bearer $bearer';
      }
      if (body != null) {
        req.headers[HttpHeaders.contentTypeHeader] = 'application/json';
        req.body = jsonEncode(body);
      }
      final response =
          await _client.send(req).timeout(const Duration(seconds: 15));
      final bytes = <int>[];
      await for (final chunk in response.stream.timeout(
        const Duration(seconds: 15),
      )) {
        bytes.addAll(chunk);
        if (bytes.length > 65536) {
          throw const FormatException('Invalid platform response');
        }
      }
      final object = jsonDecode(utf8.decode(bytes));
      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw PlatformAuthFailure(response.statusCode);
      }
      if (object is! Map<String, dynamic>) {
        throw const FormatException('Invalid platform response');
      }
      return Map<String, Object?>.from(object);
    } on SocketException {
      throw const PlatformAuthNetworkFailure();
    } on TlsException {
      throw const PlatformAuthNetworkFailure();
    } on HttpException {
      throw const PlatformAuthNetworkFailure();
    } on http.ClientException {
      throw const PlatformAuthNetworkFailure();
    } on TimeoutException {
      throw const PlatformAuthNetworkFailure();
    }
  }
}
