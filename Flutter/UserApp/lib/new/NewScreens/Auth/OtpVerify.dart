import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/textStyles.dart';
import 'package:fav_app/new/Controllers/auth_controller.dart';
import 'package:fav_app/new/NewScreens/Auth/auth_shell.dart';
import 'package:fav_app/new/NewScreens/Widgets/customToast.dart';
import 'package:fav_app/new/Services/common/toast_guard.dart';
import 'package:fav_app/old/Services/Auth/login_services.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:pinput/pinput.dart';


class OtpVerify extends StatefulWidget {
  OtpVerify({super.key, required this.mobileNumber, this.body});
  var mobileNumber;
  final Map<String, dynamic>? body;
  @override
  State<OtpVerify> createState() => _OtpVerifyState();
}

class _OtpVerifyState extends State<OtpVerify> {
  @override
  void initState() {
    super.initState();
    authController.resendTimer();
  }

  final otpKey = GlobalKey<FormState>();
  TextEditingController otpController = TextEditingController();
  List<String> otplist = List<String>.filled(1, '');
  bool hide = true;
  final AuthController authController = Get.find();
  @override
  void dispose() {
    authController.loadingBtnReset();
    authController.resetTimer();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final mobile = '${widget.mobileNumber}';
    final shown = mobile.length == 10 ? '+91 ${mobile.substring(0, 5)} ${mobile.substring(5)}' : mobile;
    return AuthShell(
      showBack: true,
      title: AppText.t('signup.enter_the_code', 'Enter the code'),
      subtitle: AppText.t('signup.we_sent_a_digit_code_to', 'We sent a {otp_length}-digit code to {shown}', {'otp_length': LoginServices.otpLength, 'shown': shown}),
      children: [
        Form(key: otpKey, child: otpBoxes()),
        resendButton(),
        const SizedBox(height: 8),
        Obx(() => AuthButton(text: AppText.t('signup.verify_otp', 'Verify OTP'), loading: authController.isLoading.isTrue, onTap: _verify)),
        const SizedBox(height: 6),
        Center(
          child: TextButton(
            onPressed: () => Navigator.maybePop(context),
            child: Text(AppText.t('signup.wrong_number_change_it', 'Wrong number? Change it'), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: primaryDark)),
          ),
        ),
      ],
    );
  }

  void _verify() {
    if (!validateAndSave()) return;
    if (otpController.text.isEmpty) {
      customToast(message: AppText.t('signup.please_enter_otp', 'Please Enter Otp'));
      return;
    }
    if (otpController.text.length != LoginServices.otpLength) {
      customToast(message: AppText.t('signup.invalid_otp', 'Invalid Otp'));
      return;
    }
    final body = <String, dynamic>{...?widget.body};
    body['MobileNumber'] = widget.mobileNumber;
    body['OTP'] = otpController.text;
    authController.verifyOtp(body: body, context: context);
    ToastGuard.blockAllToasts = false;
  }

  Widget otpBoxes() {
    final box = PinTheme(
      width: 58,
      height: 62,
      textStyle: GoogleFonts.poppins(fontSize: 22, fontWeight: FontWeight.w700, color: tColor),
      decoration: BoxDecoration(
        color: const Color(0xFFF4F9F6),
        border: Border.all(width: 1.2, color: const Color(0xFFE2E8F0)),
        borderRadius: BorderRadius.circular(14),
      ),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Pinput(
        length: LoginServices.otpLength,
        controller: otpController,
        autofocus: true,
        autofillHints: const [AutofillHints.oneTimeCode],
        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
        defaultPinTheme: box,
        focusedPinTheme: box.copyWith(
          decoration: box.decoration!.copyWith(color: white, border: Border.all(width: 1.8, color: primary)),
        ),
        submittedPinTheme: box.copyWith(
          decoration: box.decoration!.copyWith(color: const Color(0xFFF0FDF4), border: Border.all(width: 1.2, color: primary)),
        ),
        onCompleted: (_) => _verify(),
      ),
    );
  }

  Widget resendButton() {
    return Obx(
      () => authController.isResend.isTrue
          ? Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    AppText.t('signup.resend_otp_in', 'Resend OTP In '),
                    style: GoogleFonts.poppins(
                        fontWeight: FontWeight.w500, color: ordersPrimaryColor),
                  ),
                  Text(
                    authController.finalTimer.value <= 9
                        ? '00:0${authController.finalTimer.value}'
                        : '00:${authController.finalTimer.value}',
                    style: customTextstyle(
                        color: primary, fontWeight: FontWeight.w600),
                  )
                ],
              ),
            )
          : Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  AppText.t('signup.didn_t_receive_code', 'Didn’t receive code ?'),
                  style: GoogleFonts.poppins(fontWeight: FontWeight.w500),
                ),
                TextButton(
                    onPressed: () {
                      otpController.clear();
                      Map<String, dynamic> body = <String, dynamic>{};
                      body['MobileNumber'] = widget.mobileNumber;

                      authController.sendOtp(
                        resend: true,
                        context: context,
                        body: body,
                      );
                    },
                    child: Text(
                      AppText.t('signup.resend', 'Resend'),
                      style: customTextstyle(
                          color: primary, fontWeight: FontWeight.w600),
                    )),
              ],
            ),
    );
  }

  bool validateAndSave() {
    final form = otpKey.currentState!;
    if (!form.validate()) {
      return false;
    } else {
      form.save();

      return true;
    }
  }
}
