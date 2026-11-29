import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Services/common/customer_message.dart';
import 'package:fav_app/new/Services/common/toast_guard.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:responsive_sizer/responsive_sizer.dart';

// The last message shown, so the same one is not repeated when several background
// requests fail together (for example when the connection drops).
String? _lastShown;
DateTime _lastShownAt = DateTime.fromMillisecondsSinceEpoch(0);

/// The only pop-up message in the app. Error and technical text is never shown to
/// customers (see customer_message.dart); everything else is shown once.
customToast({String? message, ToastGravity? gravity}) {
  if (ToastGuard.blockAllToasts) return null;
  final text = customerMessage(message);
  if (text == null) return null;
  final now = DateTime.now();
  if (text == _lastShown && now.difference(_lastShownAt) < const Duration(seconds: 4)) return null;
  _lastShown = text;
  _lastShownAt = now;
  return Fluttertoast.showToast(
      msg: text,
      toastLength: Toast.LENGTH_SHORT,
      gravity: gravity ?? ToastGravity.BOTTOM,
      timeInSecForIosWeb: 1,
      backgroundColor: black,
      textColor: white,
      fontSize: 15.sp);
}
