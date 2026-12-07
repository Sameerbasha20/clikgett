import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/validators.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/imageslist.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

const _leaf = Color(0xFF14532D);
const _fresh = Color(0xFF16A34A);

/// Login / sign-up layout: a green hero with the logo, and a white sheet that holds the
/// form and, under it, what ClikGett offers.
class AuthShell extends StatelessWidget {
  final String title;
  final String subtitle;
  final List<Widget> children;
  /// Shows a back arrow on the green header (e.g. the code screen, opened from login).
  final bool showBack;

  const AuthShell({super.key, required this.title, required this.subtitle, required this.children, this.showBack = false});

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.of(context).padding.top;
    return Scaffold(
      backgroundColor: _leaf,
      body: SingleChildScrollView(
        physics: const ClampingScrollPhysics(),
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: MediaQuery.of(context).size.height),
          child: Column(children: [
            _hero(context, top),
            Container(
              width: double.infinity,
              constraints: BoxConstraints(minHeight: MediaQuery.of(context).size.height - top - 260),
              padding: const EdgeInsets.fromLTRB(22, 26, 22, 24),
              decoration: const BoxDecoration(
                color: white,
                borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: GoogleFonts.poppins(fontSize: 26, fontWeight: FontWeight.w800, color: tColor, height: 1.15)),
                const SizedBox(height: 4),
                Text(subtitle, style: GoogleFonts.poppins(fontSize: 14, color: tColor3)),
                const SizedBox(height: 22),
                ...children,
                const SizedBox(height: 28),
                const _Perks(),
              ]),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _hero(BuildContext context, double top) => Container(
        height: 260 + top,
        width: double.infinity,
        decoration: const BoxDecoration(
          gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [_leaf, _fresh]),
        ),
        child: Stack(children: [
          // Soft background shapes (no emoji: they covered the tagline and looked like clip art).
          Positioned(right: -60, top: top - 40, child: _ring(190)),
          Positioned(left: -50, bottom: -70, child: _ring(170)),
          Positioned(left: 40, top: top + 30, child: _dot(10)),
          Positioned(right: 60, bottom: 46, child: _dot(14)),
          Positioned.fill(
            top: top,
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              Container(
                width: 78,
                height: 78,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(22),
                  boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.25), blurRadius: 18, offset: const Offset(0, 8))],
                ),
                clipBehavior: Clip.antiAlias,
                child: Image.asset(logo, fit: BoxFit.cover),
              ),
              const SizedBox(height: 12),
              Text(AppText.t('signup.clikgett', 'ClikGett'), style: GoogleFonts.poppins(fontSize: 28, fontWeight: FontWeight.w800, color: white, letterSpacing: 0.3)),
              Text(AppText.t('signup.fresh_groceries_at_your_door_in', 'Fresh groceries at your door in minutes'),
                  style: GoogleFonts.poppins(fontSize: 13, color: white.withOpacity(0.88))),
            ]),
          ),
          if (showBack)
            Positioned(
              left: 6,
              top: top + 4,
              child: IconButton(
                onPressed: () => Navigator.maybePop(context),
                icon: const Icon(Icons.arrow_back_rounded, color: white),
              ),
            ),
        ]),
      );
}

Widget _ring(double size) => Container(
      width: size,
      height: size,
      decoration: BoxDecoration(shape: BoxShape.circle, color: white.withOpacity(0.07)),
    );

Widget _dot(double size) => Container(
      width: size,
      height: size,
      decoration: BoxDecoration(shape: BoxShape.circle, color: white.withOpacity(0.22)),
    );

/// Three things ClikGett offers, under the form.
class _Perks extends StatelessWidget {
  const _Perks();

  @override
  Widget build(BuildContext context) {
    Widget perk(IconData icon, String text) => Expanded(
          child: Column(children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: const Color(0xFFF0FDF4), borderRadius: BorderRadius.circular(14)),
              child: Icon(icon, color: _fresh, size: 22),
            ),
            const SizedBox(height: 6),
            Text(text, textAlign: TextAlign.center, style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3, height: 1.25)),
          ]),
        );
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      perk(Icons.bolt_rounded, 'Fast delivery\nfrom your local store'),
      perk(Icons.payments_outlined, 'Cash or UPI\non delivery'),
      perk(Icons.receipt_long_outlined, 'Order by photo\nor print documents'),
    ]);
  }
}

/// Rounded input with a leading icon, used for name, phone and referral code.
class AuthField extends StatelessWidget {
  final TextEditingController controller;
  final String label;
  final String hint;
  final IconData icon;
  final bool phone;
  final TextInputAction action;
  final FocusNode? focusNode;
  final ValueChanged<String>? onSubmitted;
  final String? Function(String?)? validator;
  final List<TextInputFormatter>? formatters;
  final TextCapitalization capitalization;

  const AuthField({
    super.key,
    required this.controller,
    required this.label,
    required this.hint,
    required this.icon,
    this.phone = false,
    this.action = TextInputAction.next,
    this.focusNode,
    this.onSubmitted,
    this.validator,
    this.formatters,
    this.capitalization = TextCapitalization.none,
  });

  @override
  Widget build(BuildContext context) {
    final border = OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: cardBorder));
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: tColor4)),
        const SizedBox(height: 6),
        TextFormField(
          controller: controller,
          focusNode: focusNode,
          keyboardType: phone ? TextInputType.phone : TextInputType.text,
          textInputAction: action,
          textCapitalization: capitalization,
          onFieldSubmitted: onSubmitted,
          validator: validator,
          inputFormatters: formatters ?? (phone ? [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(10)] : null),
          style: GoogleFonts.poppins(fontSize: 16, fontWeight: FontWeight.w600, color: tColor, letterSpacing: phone ? 1.2 : 0),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w400, color: grey70, letterSpacing: 0),
            filled: true,
            fillColor: const Color(0xFFF6FBF7),
            contentPadding: const EdgeInsets.symmetric(vertical: 16, horizontal: 14),
            prefixIcon: Padding(
              padding: const EdgeInsets.only(left: 12, right: 8),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(icon, color: _fresh, size: 22),
                if (phone) ...[
                  const SizedBox(width: 8),
                  Text('+91', style: GoogleFonts.poppins(fontSize: 16, fontWeight: FontWeight.w600, color: tColor)),
                  Container(width: 1, height: 22, margin: const EdgeInsets.only(left: 10), color: cardBorder),
                ],
              ]),
            ),
            enabledBorder: border,
            border: border,
            focusedBorder: border.copyWith(borderSide: const BorderSide(color: _fresh, width: 1.6)),
            errorBorder: border.copyWith(borderSide: const BorderSide(color: red)),
            focusedErrorBorder: border.copyWith(borderSide: const BorderSide(color: red, width: 1.6)),
          ),
        ),
      ]),
    );
  }
}

/// Indian mobile number: 10 digits starting with 6-9.
String? validateMobile(String? v) => V.mobile(v);

/// Full-width gradient button with a trailing arrow and a loading state.
class AuthButton extends StatelessWidget {
  final String text;
  final bool loading;
  final VoidCallback onTap;

  const AuthButton({super.key, required this.text, required this.onTap, this.loading = false});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 56,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [_fresh, Color(0xFF22C55E)]),
          borderRadius: BorderRadius.circular(18),
          boxShadow: [BoxShadow(color: _fresh.withOpacity(0.35), blurRadius: 16, offset: const Offset(0, 6))],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(18),
            onTap: loading ? null : onTap,
            child: Center(
              child: loading
                  ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2.6, color: white))
                  : Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(text, style: GoogleFonts.poppins(fontSize: 17, fontWeight: FontWeight.w700, color: white)),
                      const SizedBox(width: 8),
                      const Icon(Icons.arrow_forward_rounded, color: white),
                    ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Don't have an account? Register" style footer link.
class AuthSwitch extends StatelessWidget {
  final String question;
  final String action;
  final VoidCallback onTap;

  const AuthSwitch({super.key, required this.question, required this.action, required this.onTap});

  @override
  Widget build(BuildContext context) => Center(
        child: TextButton(
          onPressed: onTap,
          child: Text.rich(TextSpan(children: [
            TextSpan(text: '$question ', style: GoogleFonts.poppins(fontSize: 14.5, color: tColor3)),
            TextSpan(text: action, style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w700, color: _fresh)),
          ])),
        ),
      );
}
