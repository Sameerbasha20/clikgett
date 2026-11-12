import 'package:fav_app/new/Constants/colors.dart';
import 'package:fluttertoast/fluttertoast.dart';
import 'package:responsive_sizer/responsive_sizer.dart';

/// Technical error text (exceptions, stack details) is never shown to customers.
final _technical = RegExp(
    r"NoSuchMethodError|Exception|Error:|type '|is not a subtype|Null check|RangeError|FormatException|"
    r"SocketException|Failed host lookup|Connection (refused|reset|closed)|HandshakeException|TimeoutException|ClientException");

String _friendly(String message) {
  if (!_technical.hasMatch(message)) return message;
  if (RegExp(r'SocketException|Failed host lookup|Connection|Handshake|Timeout|ClientException').hasMatch(message)) {
    return 'Could not reach ClikGett. Check your internet and try again.';
  }
  return 'Something went wrong. Please try again.';
}

customToast({required String message, ToastGravity? gravity}) {
  return Fluttertoast.showToast(
      msg: _friendly(message),
      toastLength: Toast.LENGTH_SHORT,
      gravity: gravity ?? ToastGravity.BOTTOM,
      timeInSecForIosWeb: 1,
      backgroundColor: black,
      textColor: white,
      fontSize: 15.sp);
}
