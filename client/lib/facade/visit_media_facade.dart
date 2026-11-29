import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';

import '../core/visit_media.dart';
import 'staff_auth_facade.dart';
import 'staff_auth_transport.dart';

class VisitMediaFacade {
  VisitMediaFacade(this._auth, this._transport);
  final StaffAuthFacade _auth;
  final StaffHttpTransport _transport;

  Map<String, Object?> _object(Uint8List bytes) {
    final value = jsonDecode(utf8.decode(bytes));
    if (value is! Map<String, dynamic>) {
      throw const FormatException('Invalid media response');
    }
    return Map<String, Object?>.from(value);
  }

  Future<List<VisitMedia>> list(String tenant, String location, String visit) =>
      _auth.authorized((token) async {
        final data = _object(await _transport.sendVisitMedia(
          method: 'GET',
          visitId: visit,
          bearer: token,
          tenantId: tenant,
          locationId: location,
        ));
        final items = data['items'];
        if (items is! List) throw const FormatException('Invalid media list');
        return items.map((item) {
          if (item is! Map<String, dynamic>) {
            throw const FormatException('Invalid media item');
          }
          return VisitMedia.fromJson(Map<String, Object?>.from(item), visit);
        }).toList(growable: false);
      });

  Future<VisitMedia> upload(String tenant, String location, String visit,
          Uint8List image, String key) =>
      _auth.authorizedOnce((token) async {
        final result = VisitMedia.fromJson(
            _object(await _transport.sendVisitMedia(
              method: 'POST',
              visitId: visit,
              bearer: token,
              tenantId: tenant,
              locationId: location,
              image: image,
              key: key,
            )),
            visit);
        if (result.sizeBytes != image.length ||
            result.mimeType != imageMime(image) ||
            result.sha256 != sha256.convert(image).toString()) {
          throw const FormatException('Uploaded media mismatch');
        }
        return result;
      });

  Future<Uint8List> content(
          String tenant, String location, String visit, VisitMedia link) =>
      _auth.authorized((token) async {
        if (link.visitId != visit) {
          throw const FormatException('Media visit mismatch');
        }
        final bytes = await _transport.sendVisitMedia(
          method: 'GET',
          visitId: visit,
          linkId: link.id,
          bearer: token,
          tenantId: tenant,
          locationId: location,
        );
        if (bytes.length != link.sizeBytes ||
            imageMime(bytes) != link.mimeType ||
            sha256.convert(bytes).toString() != link.sha256) {
          throw const FormatException('Media content mismatch');
        }
        return bytes;
      });
}
