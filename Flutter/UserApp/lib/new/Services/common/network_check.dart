import 'dart:async';
import 'dart:io';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:fav_app/old/Services/common/interneet_error.dart';
import 'package:flutter/material.dart';

/// Before a request: is the phone online?
///
/// Only a real "no network" counts as offline (VPN, ethernet and other connection types are
/// fine), and even then the server is tried once, because phones briefly report "none" while
/// switching between Wi-Fi and mobile data. Returns true when online; otherwise shows the
/// "no internet" dialog (Retry checks again) and returns null. Closing it never quits the app.
class Network {
  static const _probeHost = 'api.clikgett.com';

  static Future<bool> _reachable() async {
    try {
      final result = await InternetAddress.lookup(_probeHost).timeout(const Duration(seconds: 3));
      return result.isNotEmpty && result.first.rawAddress.isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  static Future networkCheck(BuildContext context) async {
    final connectivity = await Connectivity().checkConnectivity();
    if (connectivity != ConnectivityResult.none) return true;
    if (await _reachable()) return true;
    if (!context.mounted) return null;
    final retry = await showDialog(
      barrierDismissible: false,
      context: context,
      builder: (_) => InternetError(),
    );
    if (retry == true && context.mounted) return networkCheck(context);
    return null;
  }
}
