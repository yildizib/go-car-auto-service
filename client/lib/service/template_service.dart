import '../facade/template_facade.dart';
import '../core/api_contract.dart';

class TemplateException implements Exception {
  const TemplateException(this.statusCode);
  final int statusCode;
}

class TemplateService {
  TemplateService(this._facade);
  final TemplateFacade _facade;
  Future<Map<String, Object?>> request(
    String method,
    String path,
    String tenant,
    String location, [
    Map<String, Object?>? body,
  ]) async {
    try {
      return await _facade.send(
          method, '/api/v1/templates$path', tenant, location, body);
    } on ApiFailure catch (e) {
      throw TemplateException(e.statusCode);
    }
  }
}
