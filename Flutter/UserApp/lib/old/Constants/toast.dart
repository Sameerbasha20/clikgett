import 'package:fav_app/new/NewScreens/Widgets/customToast.dart' as shared;
import 'package:fluttertoast/fluttertoast.dart';

/// Same pop-up as everywhere else (errors are never shown to customers). This was the
/// white/orange "Error" toast seen after adding to cart from search.
customToast({String? message, ToastGravity? gravity}) =>
    shared.customToast(message: message, gravity: gravity);
