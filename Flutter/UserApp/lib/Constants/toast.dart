import 'package:fav_app/new/NewScreens/Widgets/customToast.dart' as shared;
import 'package:fluttertoast/fluttertoast.dart';

/// Same pop-up as everywhere else (errors are never shown to customers).
customToast({required String message, ToastGravity? gravity}) =>
    shared.customToast(message: message, gravity: gravity);
