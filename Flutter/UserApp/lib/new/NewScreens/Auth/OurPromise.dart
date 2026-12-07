import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/NewScreens/Auth/auth_shell.dart';
import 'package:fav_app/new/NewScreens/Homepage/Homepage.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _leaf = Color(0xFF14532D);
const _fresh = Color(0xFF16A34A);

/// Shown once per phone, right after a new customer signs up: what ClikGett promises.
/// "Start shopping" goes to the home screen (back can't return here). If it was already
/// shown on this phone, it goes straight to the home screen.
class OurPromise extends StatefulWidget {
  const OurPromise({super.key});

  @override
  State<OurPromise> createState() => _OurPromiseState();
}

class _OurPromiseState extends State<OurPromise> {
  static const _seenKey = 'our_promise_seen';
  bool _show = false;

  @override
  void initState() {
    super.initState();
    _decide();
  }

  Future<void> _decide() async {
    bool seen = false;
    try {
      final prefs = await SharedPreferences.getInstance();
      seen = prefs.getBool(_seenKey) ?? false;
      if (!seen) await prefs.setBool(_seenKey, true);
    } catch (_) {/* show it */}
    if (!mounted) return;
    if (seen) {
      _start(context);
    } else {
      setState(() => _show = true);
    }
  }

  static const _promises = [
    _Promise(Icons.sell_rounded, 'Never at MRP',
        'Not even a single product is sold at its MRP. You always pay less than the price printed on the pack.'),
    _Promise(Icons.receipt_long_rounded, 'No extra charges, ever',
        'No packing, handling or platform fees at any time. What you see on the product is what you pay for it.'),
    _Promise(Icons.bolt_rounded, 'Fresh and fast', 'Groceries and daily needs at your door in minutes.'),
  ];

  void _start(BuildContext context) {
    Navigator.of(context).pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => const Homepage()), (route) => false);
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.of(context).padding.top;
    if (!_show) return const Scaffold(backgroundColor: _leaf);
    return Scaffold(
      backgroundColor: _leaf,
      body: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(22, top + 28, 22, 28),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _Appear(
            delay: 0,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(color: white.withOpacity(0.12), borderRadius: BorderRadius.circular(20)),
              child: Text(AppText.t('promise.welcome_to_clikgett', 'Welcome to ClikGett'), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: white)),
            ),
          ),
          const SizedBox(height: 16),
          _Appear(
            delay: 80,
            child: Text(AppText.t('promise.our_promise_to_you', 'Our promise\nto you'),
                style: GoogleFonts.poppins(fontSize: 34, fontWeight: FontWeight.w800, color: white, height: 1.1)),
          ),
          const SizedBox(height: 10),
          _Appear(
            delay: 160,
            child: Text(AppText.t('promise.every_order_every_day', 'Every order, every day.'),
                style: GoogleFonts.poppins(fontSize: 15, color: white.withOpacity(0.8))),
          ),
          const SizedBox(height: 28),
          for (var i = 0; i < _promises.length; i++) ...[
            _Appear(delay: 260 + i * 140, child: _PromiseCard(icon: _promises[i].icon, title: _promises[i].title, text: _promises[i].text, highlight: i < 2)),
            const SizedBox(height: 14),
          ],
          const SizedBox(height: 18),
          _Appear(delay: 260 + _promises.length * 140, child: AuthButton(text: AppText.t('promise.start_shopping', 'Start shopping'), onTap: () => _start(context))),
        ]),
      ),
    );
  }
}

class _Promise {
  final IconData icon;
  final String title;
  final String text;
  const _Promise(this.icon, this.title, this.text);
}

class _PromiseCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String text;
  final bool highlight;

  const _PromiseCard({required this.icon, required this.title, required this.text, this.highlight = false});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: white,
        borderRadius: BorderRadius.circular(20),
        border: highlight ? Border.all(color: const Color(0xFF86EFAC), width: 2) : null,
        boxShadow: [BoxShadow(color: Colors.black.withOpacity(0.12), blurRadius: 18, offset: const Offset(0, 8))],
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 48,
          height: 48,
          decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(14)),
          child: Icon(icon, color: _fresh, size: 26),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: GoogleFonts.poppins(fontSize: 17, fontWeight: FontWeight.w800, color: tColor)),
            const SizedBox(height: 4),
            Text(text, style: GoogleFonts.poppins(fontSize: 13.5, color: tColor3, height: 1.4)),
          ]),
        ),
      ]),
    );
  }
}

/// Fades and slides a child in after [delay] milliseconds.
class _Appear extends StatelessWidget {
  final int delay;
  final Widget child;

  const _Appear({required this.delay, required this.child});

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Duration(milliseconds: 450 + delay),
      curve: Interval(delay / (450 + delay), 1, curve: Curves.easeOutCubic),
      builder: (context, t, c) => Opacity(
        opacity: t,
        child: Transform.translate(offset: Offset(0, (1 - t) * 18), child: c),
      ),
      child: child,
    );
  }
}
