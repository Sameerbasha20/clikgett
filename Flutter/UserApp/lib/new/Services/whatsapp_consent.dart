import 'dart:convert';

import 'package:fav_app/constants.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Services/common/common_services.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

/// Notification preferences on the server (GET/PUT /users/notification-preferences).
/// WhatsApp is null until the customer answers; the answer and its time are kept for consent records.
class NotificationPrefs {
  NotificationPrefs._();

  static Uri get _url => Uri.parse('${Constants.baseUrl}/users/notification-preferences');

  static Future<Map<String, String>> _headers() async => {
        'Content-Type': 'application/json',
        'Authorization': 'token ${await CommonServices.getToken()}',
      };

  /// The saved preferences, or null when they could not be loaded.
  static Future<Map<String, dynamic>?> load() async {
    try {
      final res = jsonDecode((await http.get(_url, headers: await _headers()).timeout(const Duration(seconds: 10))).body);
      return res is Map<String, dynamic> && res['Status'] == 1 ? res : null;
    } catch (_) {
      return null;
    }
  }

  /// Saves the fields given. True when saved.
  static Future<bool> save({bool? orderUpdates, bool? offers, bool? whatsApp}) async {
    try {
      final res = jsonDecode((await http.put(_url,
              headers: await _headers(),
              body: jsonEncode({
                if (orderUpdates != null) 'OrderUpdates': orderUpdates,
                if (offers != null) 'Offers': offers,
                if (whatsApp != null) 'WhatsApp': whatsApp,
              })))
          .body);
      return res is Map && res['Status'] == 1;
    } catch (_) {
      return false;
    }
  }
}

/// Asks a signed-in customer once whether they want order updates on WhatsApp.
class WhatsAppAsk {
  WhatsAppAsk._();

  static const _kAsked = 'whatsapp_consent_asked_v1';
  static const _kLater = 'whatsapp_consent_later_v1';
  static bool _running = false;

  /// Shows the question if the customer has not answered yet (on this phone or any other).
  static Future<void> maybeAsk(BuildContext context) async {
    if (_running) return;
    _running = true;
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(_kAsked) == true) return;
      // Closed without answering: not again for 3 days.
      final later = prefs.getInt(_kLater) ?? 0;
      if (DateTime.now().millisecondsSinceEpoch - later < const Duration(days: 3).inMilliseconds) return;
      if ((await CommonServices.getToken()).isEmpty) return;
      final saved = await NotificationPrefs.load();
      if (saved == null) return; // try again next time
      if (saved['WhatsApp'] != null) {
        await prefs.setBool(_kAsked, true);
        return;
      }
      if (!context.mounted) return;
      final answer = await showModalBottomSheet<bool>(
        context: context,
        backgroundColor: white,
        isDismissible: true,
        shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
        builder: (ctx) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(width: 40, height: 4, decoration: BoxDecoration(color: cardBorder, borderRadius: BorderRadius.circular(2))),
              const SizedBox(height: 18),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: const BoxDecoration(color: Color(0xFFE8F8EE), shape: BoxShape.circle),
                child: const Icon(Icons.chat_rounded, color: Color(0xFF25D366), size: 34),
              ),
              const SizedBox(height: 14),
              Text(AppText.t('whatsapp.title', 'Get updates on WhatsApp?'),
                  textAlign: TextAlign.center, style: GoogleFonts.poppins(fontSize: 18, fontWeight: FontWeight.w700, color: tColor)),
              const SizedBox(height: 6),
              Text(
                  AppText.t('whatsapp.message',
                      'We can send your order updates and the best offers on WhatsApp. You can change this anytime in Profile > Notification settings.'),
                  textAlign: TextAlign.center,
                  style: GoogleFonts.poppins(fontSize: 13, color: tColor3)),
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF25D366), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                  onPressed: () => Navigator.pop(ctx, true),
                  child: Text(AppText.t('whatsapp.yes', 'Yes, send on WhatsApp'),
                      style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: white)),
                ),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(AppText.t('whatsapp.no', 'No, thanks'), style: GoogleFonts.poppins(fontSize: 14, color: tColor3)),
              ),
            ]),
          ),
        ),
      );
      if (answer == null) {
        await prefs.setInt(_kLater, DateTime.now().millisecondsSinceEpoch);
        return;
      }
      if (await NotificationPrefs.save(whatsApp: answer)) await prefs.setBool(_kAsked, true);
    } finally {
      _running = false;
    }
  }
}
