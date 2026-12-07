import 'dart:async';
import 'dart:convert';

import 'package:get/get.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../../Constants/Constants.dart';

/// Texts the admin can change without a new app version (admin > App Texts).
///
/// Every text is written in the app as `AppText.t('section.name', 'Built-in text')`. The app shows the
/// admin's version when there is one, else the built-in text. Values the app fills in are written
/// `{like_this}`: `AppText.t('cart.add_more', 'Add ₹{amount} more', {'amount': '49'})`.
///
/// The backend's list of texts (Backend/server/data/app_texts.json) is made from these calls by
/// Backend/server/tools/extract_app_texts.js, so keys and built-in texts must be plain string
/// literals (no `$` in them).
class AppText {
  AppText._();

  static final RxMap<String, String> _texts = <String, String>{}.obs;
  static String _version = '';
  static const _kTexts = 'app_texts_v1';
  static const _kVersion = 'app_texts_version_v1';
  static final RegExp _slot = RegExp(r'\{([a-zA-Z_][a-zA-Z0-9_]*)\}');

  /// The text for [key]: the admin's version, or [builtIn]. [values] fill the {placeholders}.
  static String t(String key, String builtIn, [Map<String, Object?>? values]) {
    final changed = _texts[key];
    final text = (changed != null && changed.trim().isNotEmpty) ? changed : builtIn;
    if (values == null || values.isEmpty) return text;
    return text.replaceAllMapped(_slot, (m) {
      final name = m.group(1)!;
      return values.containsKey(name) ? '${values[name] ?? ''}' : m.group(0)!;
    });
  }

  /// The texts saved last time (instant, no network). Call before runApp.
  static Future<void> loadSaved() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kTexts);
      _version = prefs.getString(_kVersion) ?? '';
      if (raw != null && raw.isNotEmpty) {
        final map = jsonDecode(raw);
        if (map is Map) _texts.assignAll(map.map((k, v) => MapEntry('$k', '$v')));
      }
    } catch (_) {
      // Built-in texts are used.
    }
  }

  /// Downloads the admin's latest texts. Never throws; keeps the saved texts when offline.
  static Future<void> refresh() async {
    try {
      final uri = Uri.parse('${Constants.baseUrl}/app-texts').replace(queryParameters: _version.isEmpty ? null : {'v': _version});
      final res = await http.get(uri).timeout(const Duration(seconds: 6));
      if (res.statusCode != 200) return;
      final body = jsonDecode(res.body);
      if (body is! Map || body['Status'] != 1 || body['Same'] == true) return;
      final texts = body['Texts'];
      if (texts is! Map) return;
      _texts.assignAll(texts.map((k, v) => MapEntry('$k', '$v')));
      _version = '${body['Version'] ?? ''}';
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kTexts, jsonEncode(_texts));
      await prefs.setString(_kVersion, _version);
    } catch (_) {
      // Offline or server busy: keep what we have.
    }
  }
}
