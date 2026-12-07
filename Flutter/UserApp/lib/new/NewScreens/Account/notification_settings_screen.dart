import 'package:fav_app/constants.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/skeletons.dart';
import 'package:fav_app/new/NewScreens/Widgets/customToast.dart';
import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Services/whatsapp_consent.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Lets the customer switch push notifications for order updates and offers on or off, and
/// choose whether we may message them on WhatsApp. The in-app notification list keeps every message.
class NotificationSettingsScreen extends StatefulWidget {
  const NotificationSettingsScreen({super.key});

  @override
  State<NotificationSettingsScreen> createState() => _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState extends State<NotificationSettingsScreen> {
  bool _loading = true;
  bool _orderUpdates = true;
  bool _offers = true;
  bool _whatsApp = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await NotificationPrefs.load();
    if (res != null && mounted) {
      setState(() {
        _orderUpdates = res['OrderUpdates'] != false;
        _offers = res['Offers'] != false;
        _whatsApp = res['WhatsApp'] == true;
      });
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _save({bool? orderUpdates, bool? offers, bool? whatsApp}) async {
    final before = [_orderUpdates, _offers, _whatsApp];
    setState(() {
      _orderUpdates = orderUpdates ?? _orderUpdates;
      _offers = offers ?? _offers;
      _whatsApp = whatsApp ?? _whatsApp;
    });
    if (await NotificationPrefs.save(orderUpdates: orderUpdates, offers: offers, whatsApp: whatsApp)) return;
    customToast(message: AppText.t('profile.could_not_save_check_your_connection', 'Could not save. Check your connection and try again.'));
    if (mounted) {
      setState(() {
        _orderUpdates = before[0];
        _offers = before[1];
        _whatsApp = before[2];
      });
    }
  }

  Widget _tile(String title, String subtitle, bool value, ValueChanged<bool> onChanged) {
    return SwitchListTile.adaptive(
      value: value,
      onChanged: onChanged,
      activeColor: Appprimary,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      title: Text(title, style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w600)),
      subtitle: Text(subtitle, style: GoogleFonts.poppins(fontSize: 12.5, color: Colors.grey[600])),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: bg,
      appBar: AppBar(
        surfaceTintColor: Colors.white,
        title: Text(AppText.t('profile.notification_settings', 'Notification settings'), style: GoogleFonts.poppins(fontSize: 18, fontWeight: FontWeight.w600)),
      ),
      body: _loading
          ? const Skeleton(kind: SkeletonKind.form)
          : ListView(
              padding: const EdgeInsets.all(12),
              children: [
                Container(
                  decoration: BoxDecoration(color: white, borderRadius: BorderRadius.circular(12)),
                  child: Column(children: [
                    _tile(
                        AppText.t('profile.order_updates', 'Order updates'),
                        AppText.t('profile.order_updates_note', 'Order confirmed, out for delivery, delivered, refunds and ClikGett Cash credits'),
                        _orderUpdates,
                        (v) => _save(orderUpdates: v)),
                    const Divider(height: 1),
                    _tile(AppText.t('profile.offers_reminders', 'Offers & reminders'),
                        AppText.t('profile.offers_reminders_note', 'Deals, new arrivals and items left in your cart'), _offers, (v) => _save(offers: v)),
                  ]),
                ),
                const SizedBox(height: 12),
                Container(
                  decoration: BoxDecoration(color: white, borderRadius: BorderRadius.circular(12)),
                  child: _tile(AppText.t('whatsapp.setting', 'WhatsApp messages'),
                      AppText.t('whatsapp.setting_note', 'Order updates and offers on WhatsApp'), _whatsApp, (v) => _save(whatsApp: v)),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(8, 12, 8, 0),
                  child: Text(
                    AppText.t('profile.notification_settings_note',
                        'These control phone notifications. You can still see every message under Notifications. Login OTPs are always sent by SMS.'),
                    style: GoogleFonts.poppins(fontSize: 12, color: Colors.grey[600]),
                  ),
                ),
              ],
            ),
    );
  }
}
