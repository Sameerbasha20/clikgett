import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/skeletons.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Orders/widgets/delivered_time_banner.dart';
import 'package:fav_app/new/Constants/schedule_format.dart';
import 'dart:async';

import 'package:fav_app/Screens/Orders/post_delivery_dialog.dart';
import 'package:fav_app/new/Constants/Constants.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/network_image.dart';
import 'package:fav_app/new/Controllers/cart_controller.dart';
import 'package:fav_app/new/Controllers/home_controller.dart';
import 'package:fav_app/new/Controllers/orders_controller.dart';
import 'package:fav_app/new/Controllers/wallet.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Cart/Cart.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Orders/widgets/order_progress_widgets.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Orders/widgets/view_receipt.dart';
import 'package:fav_app/new/NewScreens/Support/Support.dart';
import 'package:fav_app/new/NewScreens/Widgets/customToast.dart';
import 'package:fav_app/new/Services/order_tracking_services.dart';
import 'package:fav_app/new/Constants/validators.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

String _rs(double v) => '${Constants.rupee}${v == v.roundToDouble() ? v.toStringAsFixed(0) : v.toStringAsFixed(2)}';
String _time(DateTime? d) => d == null ? '' : DateFormat('h:mm a').format(d);
String _dateTime(DateTime? d) => d == null ? '' : DateFormat('d MMM, h:mm a').format(d);

/// Live order tracking: status, ETA, rider, delivery OTP, items and bill.
class OrderDetailsScreen extends StatefulWidget {
  const OrderDetailsScreen({super.key, this.isPastOrders = false, required this.orderNo});

  final bool isPastOrders;
  final int orderNo;

  @override
  State<OrderDetailsScreen> createState() => _OrderDetailsScreenState();
}

class _OrderDetailsScreenState extends State<OrderDetailsScreen> with WidgetsBindingObserver {
  TrackedOrder? _order;
  bool _loading = true;
  bool _busy = false;
  Timer? _poll;
  Timer? _tick;
  StreamSubscription<void>? _pushes;
  bool _fetching = false;
  bool _inBackground = false;
  int _cancelLeft = 0;
  bool _showAllItems = false;
  bool _feedbackChecked = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _pushes = OrderLiveUpdates.stream.listen((_) {
      // A push can arrive a moment before the server has the new status; check again shortly too.
      _load();
      Future.delayed(const Duration(seconds: 3), () {
        if (mounted) _load();
      });
    });
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    _tick?.cancel();
    _pushes?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Only poll while the screen is visible.
    if (state == AppLifecycleState.resumed) {
      _inBackground = false;
      _load();
    } else if (state == AppLifecycleState.paused) {
      _inBackground = true;
      _poll?.cancel();
    }
  }

  /// Polls every 10 s while the order is moving (5 s after a failed fetch), so each
  /// phase shows up on its own. A failed fetch never stops the polling.
  void _scheduleNext({bool failed = false}) {
    _poll?.cancel();
    final current = _order;
    if (!mounted || _inBackground || (current != null && OrderStatus.isFinal(current.status))) return;
    _poll = Timer(Duration(seconds: failed ? 5 : 10), _load);
  }

  Future<void> _load() async {
    if (_fetching) return;
    _fetching = true;
    TrackedOrder? order;
    try {
      order = await OrderTrackingServices.fetch(widget.orderNo);
    } finally {
      _fetching = false;
    }
    if (!mounted) return;
    final previous = _order?.status;
    setState(() {
      _loading = false;
      if (order != null) _order = order;
    });
    if (order == null) {
      _scheduleNext(failed: true);
      return;
    }

    if (previous != null && previous != order.status) {
      HapticFeedback.lightImpact();
      // Keep the home strip / orders list in step with this screen.
      Get.find<OrdersController>().getcurrentorder(context: context);
      if (OrderStatus.isCancelled(order.status)) Get.find<WalletController>().getWallet(context: context);
    }

    _startCancelCountdown(order.cancelSecondsLeft);
    _scheduleNext();
    if (order.status == OrderStatus.delivered) _maybeAskFeedback(order);
  }

  void _startCancelCountdown(int seconds) {
    _tick?.cancel();
    _cancelLeft = seconds;
    if (seconds <= 0) return;
    _tick = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) return t.cancel();
      setState(() => _cancelLeft = _cancelLeft > 0 ? _cancelLeft - 1 : 0);
      if (_cancelLeft <= 0) t.cancel();
    });
  }

  Future<void> _maybeAskFeedback(TrackedOrder order) async {
    if (_feedbackChecked) return;
    _feedbackChecked = true;
    if (await PostDeliveryFeedbackDialog.hasPromptBeenShown(order.orderId) || !mounted) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _rate(order);
    });
  }

  void _rate(TrackedOrder order) {
    PostDeliveryFeedbackDialog.show(context, orderId: order.orderId, orderTotal: order.grandTotal);
  }

  // ---------------------------------------------------------------- actions

  Future<void> _call(String phone) async {
    final uri = Uri(scheme: 'tel', path: phone.replaceAll(' ', ''));
    if (!await launchUrl(uri)) customToast(message: AppText.t('tracking.could_not_open_the_dialer', 'Could not open the dialer'));
  }

  void _openHelp() {
    Navigator.push(context, MaterialPageRoute(builder: (_) => const Support()));
  }

  Future<void> _cancel(TrackedOrder order) async {
    final reason = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => const _CancelReasonSheet(),
    );
    if (reason == null || !mounted) return;
    setState(() => _busy = true);
    final result = await OrderTrackingServices.cancel(order.orderId, reason);
    if (!mounted) return;
    setState(() => _busy = false);
    customToast(message: result.ok ? 'Order cancelled' : result.message);
    await _load();
    if (mounted) {
      Get.find<OrdersController>().getcurrentorder(context: context);
      Get.find<WalletController>().getWallet(context: context);
    }
  }

  Future<void> _reorder(TrackedOrder order) async {
    setState(() => _busy = true);
    final result = await OrderTrackingServices.reorder(order.orderId);
    if (!mounted) return;
    setState(() => _busy = false);
    if (!result.ok) {
      customToast(message: result.message);
      return;
    }
    final home = Get.find<HomeController>();
    await Get.find<CartController>().getCart(context: context, longitude: home.longitude, latitude: home.latitude);
    if (!mounted) return;
    customToast(message: result.message.isNotEmpty ? result.message : 'Items added to your cart');
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => const Cart(isFromHomeScreen: false)));
  }

  void _openInvoice(TrackedOrder order) {
    // The viewer sends the login token as a header; it never goes in the URL.
    Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => InAppPdfViewerPage(pdfUrl: '${Constants.baseUrl}/orders/invoice/${order.orderId}', orderId: order.orderId)));
  }

  // ---------------------------------------------------------------- build

  @override
  Widget build(BuildContext context) {
    final order = _order;
    return Scaffold(
      backgroundColor: bg1,
      appBar: AppBar(
        backgroundColor: white,
        foregroundColor: tColor,
        elevation: 0.5,
        titleSpacing: 0,
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(order == null ? 'Order details' : 'Order #${order.number}',
              style: GoogleFonts.poppins(fontSize: 16, fontWeight: FontWeight.w700)),
          if (order?.createdAt != null)
            Text(AppText.t('tracking.placed', 'Placed {created_at}', {'created_at': _dateTime(order!.createdAt)}), style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
        ]),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: TextButton.icon(
              onPressed: _openHelp,
              style: TextButton.styleFrom(
                foregroundColor: primaryDark,
                backgroundColor: primaryGhost,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                shape: const StadiumBorder(),
              ),
              icon: const Icon(Icons.support_agent_rounded, size: 18),
              label: Text(AppText.t('tracking.help', 'Help'), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600)),
            ),
          ),
        ],
      ),
      body: _loading
          ? const Skeleton(kind: SkeletonKind.orderDetail)
          : order == null
              ? _errorState()
              : RefreshIndicator(
                  color: primary,
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(12, 12, 12, 24),
                    children: [
                      // Delivered: one card (how fast it came + when). Otherwise the live status card.
                      if (OrderStatus.isCancelled(order.status))
                        _statusCard(order)
                      else if (order.status == OrderStatus.delivered && _deliveredBanner(order).minutes != null)
                        _deliveredBanner(order)
                      else
                        OrderHeroCard(order: order),
                      if (!OrderStatus.isFinal(order.status)) DeliveryRouteCard(order: order),
                      if (order.status == OrderStatus.arrived && order.otp != null) _otpCard(order),
                      if (order.riderName != null && [OrderStatus.assigned, OrderStatus.outForDelivery, OrderStatus.arrived].contains(order.status))
                        _riderCard(order),
                      if (OrderStatus.isCancelled(order.status))
                        _timelineCard(order)
                      else
                        _card(
                          padding: const EdgeInsets.fromLTRB(8, 14, 8, 12),
                          child: Column(children: [
                            OrderStepper(order: order),
                            if (_cancelLeft > 0) ...[const SizedBox(height: 14), _cancelCard(order)],
                          ]),
                        ),
                      _paymentCard(order),
                      _itemsCard(order),
                      if (order.savings > 0 && !OrderStatus.isCancelled(order.status)) _savingsCard(order),
                      _billCard(order),
                      _addressCard(order),
                      _actions(order),
                    ],
                  ),
                ),
    );
  }

  DeliveredTimeBanner _deliveredBanner(TrackedOrder order) => DeliveredTimeBanner(
        placedAt: order.createdAt,
        deliveredAt: order.deliveredAt ?? order.reachedAt(OrderStatus.delivered),
        promisedBy: order.estimate,
        scheduled: order.scheduled,
      );

  Widget _card({required Widget child, EdgeInsets padding = const EdgeInsets.all(14), Color? color}) => Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: padding,
        decoration: BoxDecoration(
          color: color ?? white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: cardBorder),
        ),
        child: child,
      );

  Widget _title(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Text(text, style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w700, color: tColor)),
      );

  Widget _errorState() => Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.receipt_long_outlined, size: 48, color: grey70),
          const SizedBox(height: 10),
          Text(AppText.t('tracking.could_not_load_this_order', 'Could not load this order'), style: GoogleFonts.poppins(fontSize: 14, color: tColor3)),
          TextButton(
            onPressed: () {
              setState(() => _loading = true);
              _load();
            },
            child: Text(AppText.t('tracking.retry', 'Retry')),
          ),
        ]),
      );

  Widget _statusCard(TrackedOrder o) {
    final cancelled = OrderStatus.isCancelled(o.status);
    final delivered = o.status == OrderStatus.delivered;
    String subtitle;
    if (delivered) {
      subtitle = 'Delivered ${_dateTime(o.deliveredAt ?? o.reachedAt(OrderStatus.delivered))}';
    } else if (cancelled) {
      subtitle = o.status == OrderStatus.cancelledByStore ? 'Sorry, we were unable to deliver this order.' : 'You cancelled this order.';
    } else if (o.scheduled && o.scheduledAt != null && o.status == OrderStatus.received) {
      subtitle = 'Scheduled for ${scheduledWhen(o.scheduledAt!)}';
    } else if (o.etaMinutesLeft != null && o.etaMinutesLeft! > 0) {
      subtitle = 'Arriving in about ${o.etaMinutesLeft} min · by ${_time(o.estimate)}';
    } else if (o.status == OrderStatus.arrived) {
      subtitle = 'Your delivery partner is at your location';
    } else {
      subtitle = 'Arriving shortly';
    }
    final color = cancelled ? red : primaryDark;
    final refund = cancelled && (o.paid || o.walletUsed > 0) ? _refundText(o) : null;
    return _card(
      color: cancelled ? redLight : primaryGhost,
      child: Row(children: [
        Container(
          width: 46,
          height: 46,
          decoration: BoxDecoration(color: white, shape: BoxShape.circle, border: Border.all(color: color.withOpacity(0.3))),
          child: Icon(
            cancelled
                ? Icons.cancel_outlined
                : delivered
                    ? Icons.check_circle_rounded
                    : o.status == OrderStatus.packing
                        ? Icons.inventory_2_outlined
                        : Icons.delivery_dining_rounded,
            color: color,
            size: 26,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(OrderStatus.title(o.status), style: GoogleFonts.poppins(fontSize: 17, fontWeight: FontWeight.w800, color: tColor)),
            const SizedBox(height: 2),
            Text(subtitle, style: GoogleFonts.poppins(fontSize: 12.5, color: tColor4)),
            if (o.status == OrderStatus.cancelledByStore)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: white,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: red.withOpacity(0.3)),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(AppText.t('tracking.reason_for_cancellation', 'Reason for cancellation'), style: GoogleFonts.poppins(fontSize: 12, fontWeight: FontWeight.w600, color: red)),
                  const SizedBox(height: 2),
                  Text(o.cancellationReason ?? 'The store could not complete this order.',
                      style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w600, color: tColor)),
                ]),
              ),
            if (refund != null)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(refund, style: GoogleFonts.poppins(fontSize: 12, fontWeight: FontWeight.w600, color: primaryDark)),
              ),
          ]),
        ),
      ]),
    );
  }

  String _refundText(TrackedOrder o) {
    final parts = <String>[];
    final s = (o.refundStatus ?? '').toUpperCase();
    // A customer's own cancellation refunds the online part as ClikGett Cash too.
    final online = o.paid && o.paymentMethod == 'ONLINE' ? o.grandTotal : 0.0;
    final cash = o.walletUsed + (s == 'WALLET_REFUNDED' ? online : 0);
    if (cash > 0) parts.add('${_rs(cash)} returned to your ClikGett Cash');
    if (online > 0 && s != 'WALLET_REFUNDED') {
      parts.add(s == 'INITIATED' || s == 'PROCESSED'
          ? '${_rs(online)} refund started to your original payment method (3–5 working days)'
          : '${_rs(online)} will be refunded to your original payment method');
    }
    return parts.join('. ');
  }

  Widget _otpCard(TrackedOrder o) => _card(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Icon(Icons.lock_outline_rounded, color: primaryDark),
            const SizedBox(width: 10),
            Expanded(
              child: Text(AppText.t('tracking.delivery_otp', 'Delivery OTP'), style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w700, color: tColor)),
            ),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              decoration: BoxDecoration(color: primary, borderRadius: BorderRadius.circular(10)),
              child: Text(o.otp!,
                  style: GoogleFonts.poppins(fontSize: 20, fontWeight: FontWeight.w800, color: white, letterSpacing: 3)),
            ),
          ]),
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFFFFBEB),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFFDE68A)),
            ),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.info_outline_rounded, size: 18, color: Color(0xFFB45309)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(AppText.t('tracking.share_this_otp_with_the_delivery', 'Share this OTP with the delivery partner only after checking that you have received all your items.'),
                    style: GoogleFonts.poppins(fontSize: 12.5, fontWeight: FontWeight.w600, color: const Color(0xFF92400E), height: 1.35)),
              ),
            ]),
          ),
        ]),
      );

  Widget _savingsCard(TrackedOrder o) => Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFFECFDF5), Color(0xFFD1FAE5)]),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFA7F3D0)),
        ),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            decoration: const BoxDecoration(color: white, shape: BoxShape.circle),
            child: const Icon(Icons.savings_rounded, color: primaryDark, size: 22),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text.rich(TextSpan(children: [
                TextSpan(text: AppText.t('tracking.you_saved', 'You saved '), style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w600, color: tColor)),
                TextSpan(text: _rs(o.savings), style: GoogleFonts.poppins(fontSize: 15.5, fontWeight: FontWeight.w800, color: primaryDark)),
                TextSpan(text: AppText.t('tracking.on_this_order', ' on this order'), style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w600, color: tColor)),
              ])),
              Text(
                  [
                    if (o.savings - o.discount > 0) 'Offer prices',
                    if (o.discount > 0) o.promoCode != null ? 'Coupon ${o.promoCode}' : 'Coupon',
                  ].join(' + '),
                  style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
            ]),
          ),
        ]),
      );

  Widget _riderCard(TrackedOrder o) => _card(
        child: Row(children: [
          Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(color: bg3, shape: BoxShape.circle),
            child: const Icon(Icons.person_rounded, color: tColor3),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(o.riderName!, style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w700, color: tColor)),
              Text(AppText.t('tracking.your_delivery_partner', 'Your delivery partner'), style: GoogleFonts.poppins(fontSize: 12, color: tColor3)),
            ]),
          ),
          if (o.riderPhone != null)
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: primaryDark,
                side: const BorderSide(color: primary),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              onPressed: () => _call(o.riderPhone!),
              icon: const Icon(Icons.call_rounded, size: 18),
              label: Text(AppText.t('tracking.call', 'Call')),
            ),
        ]),
      );

  Widget _cancelCard(TrackedOrder o) {
    final left = '${_cancelLeft ~/ 60}:${(_cancelLeft % 60).toString().padLeft(2, '0')}';
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 4),
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        const Icon(Icons.schedule_rounded, color: red, size: 22),
        const SizedBox(width: 10),
        Expanded(
          child: Text.rich(TextSpan(children: [
            TextSpan(text: AppText.t('tracking.you_can_cancel_for', 'You can cancel for '), style: GoogleFonts.poppins(fontSize: 12.5, color: tColor4)),
            TextSpan(text: left, style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w800, color: red)),
            TextSpan(text: AppText.t('tracking.more', ' more'), style: GoogleFonts.poppins(fontSize: 12.5, color: tColor4)),
          ])),
        ),
        TextButton(
          onPressed: _busy ? null : () => _cancel(o),
          style: TextButton.styleFrom(
            foregroundColor: red,
            backgroundColor: const Color(0xFFFEE2E2),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            minimumSize: Size.zero,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          child: Text(AppText.t('tracking.cancel_order', 'Cancel order'), style: GoogleFonts.poppins(fontSize: 12.5, fontWeight: FontWeight.w700)),
        ),
      ]),
    );
  }

  /// How this order is paid, with what is still due.
  Widget _paymentCard(TrackedOrder o) {
    final delivered = o.status == OrderStatus.delivered;
    final cancelled = OrderStatus.isCancelled(o.status);
    IconData icon;
    String title, note, badge;
    Color accent;
    if (o.paymentMethod == 'ONLINE') {
      icon = Icons.credit_card_rounded;
      if (o.paid) {
        title = 'Paid ${_rs(o.grandTotal)} online';
        note = 'Nothing to pay at delivery';
        badge = 'PAID';
        accent = primaryDark;
      } else {
        title = 'Online payment pending';
        note = 'We will confirm once the payment goes through';
        badge = 'PENDING';
        accent = const Color(0xFFD97706);
      }
    } else if (o.paymentMethod == 'WALLET') {
      icon = Icons.account_balance_wallet_rounded;
      title = 'Paid ${_rs(o.walletUsed > 0 ? o.walletUsed : o.grandTotal)} from ClikGett Cash';
      note = 'Nothing to pay at delivery';
      badge = 'PAID';
      accent = primaryDark;
    } else if (o.paid && o.paidVia == 'UPI') {
      icon = Icons.qr_code_2_rounded;
      title = 'Paid ${_rs(o.grandTotal)} via UPI';
      note = delivered ? 'Paid at the door' : 'Payment received · nothing to pay now';
      badge = 'PAID';
      accent = primaryDark;
    } else {
      icon = Icons.payments_rounded;
      title = delivered ? 'Paid ${_rs(o.grandTotal)} on delivery' : 'Pay ${_rs(o.grandTotal)} on delivery';
      note = delivered ? 'Cash / UPI' : 'Cash or UPI to the delivery partner';
      badge = delivered ? 'PAID' : 'PAY ON DELIVERY';
      accent = delivered ? primaryDark : const Color(0xFF2563EB);
    }
    if (cancelled) {
      note = 'Order cancelled';
      badge = 'CANCELLED';
      accent = tColor3;
    }
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: cardBorder),
      ),
      child: Row(children: [
        Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(color: accent.withOpacity(0.1), borderRadius: BorderRadius.circular(12)),
          child: Icon(icon, color: accent, size: 22),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w700, color: tColor)),
            Text(note, style: GoogleFonts.poppins(fontSize: 12, color: tColor3)),
          ]),
        ),
        const SizedBox(width: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(color: accent.withOpacity(0.1), borderRadius: BorderRadius.circular(20)),
          child: Text(badge, style: GoogleFonts.poppins(fontSize: 10, fontWeight: FontWeight.w700, color: accent, letterSpacing: 0.3)),
        ),
      ]),
    );
  }

  Widget _timelineCard(TrackedOrder o) {
    final List<int> steps;
    if (OrderStatus.isCancelled(o.status)) {
      steps = [
        ...OrderStatus.progress.where((s) => s != OrderStatus.delivered && o.reachedAt(s) != null),
        o.status,
      ];
    } else {
      steps = OrderStatus.progress;
    }
    final currentIndex = steps.indexOf(o.status);
    return _card(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _title('Order status'),
        for (var i = 0; i < steps.length; i++)
          _step(
            title: OrderStatus.title(steps[i]),
            time: o.reachedAt(steps[i]),
            done: currentIndex >= 0 ? i <= currentIndex : false,
            current: i == currentIndex,
            last: i == steps.length - 1,
            error: OrderStatus.isCancelled(steps[i]),
          ),
      ]),
    );
  }

  Widget _step({required String title, DateTime? time, required bool done, required bool current, required bool last, bool error = false}) {
    final color = error ? red : (done ? primary : bg2);
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(
          width: 22,
          child: Column(children: [
            Container(
              width: 16,
              height: 16,
              decoration: BoxDecoration(
                color: done ? color : white,
                shape: BoxShape.circle,
                border: Border.all(color: color, width: 2),
              ),
              child: done ? Icon(error ? Icons.close_rounded : Icons.check_rounded, size: 10, color: white) : null,
            ),
            if (!last) Expanded(child: Container(width: 2, color: done ? color : bg2)),
          ]),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Row(children: [
              Expanded(
                child: Text(title,
                    style: GoogleFonts.poppins(
                        fontSize: 13,
                        fontWeight: current ? FontWeight.w700 : FontWeight.w500,
                        color: done ? tColor : grey70)),
              ),
              if (done && time != null) Text(_time(time), style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
            ]),
          ),
        ),
      ]),
    );
  }

  static const _itemsPreview = 3;

  Widget _itemsCard(TrackedOrder o) => _card(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: _title([
                if (o.items.isNotEmpty) '${o.items.length} item${o.items.length == 1 ? '' : 's'}',
                if (o.printJobs.isNotEmpty) '${o.printJobs.length} print${o.printJobs.length == 1 ? '' : 's'}',
              ].join(' · ')),
            ),
            if (o.items.length > _itemsPreview)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: InkWell(
                  onTap: () => setState(() => _showAllItems = !_showAllItems),
                  child: Row(children: [
                    Text(_showAllItems ? 'Show less' : 'View all',
                        style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: primaryDark)),
                    Icon(_showAllItems ? Icons.expand_less_rounded : Icons.chevron_right_rounded, size: 18, color: primaryDark),
                  ]),
                ),
              ),
          ]),
          for (final job in o.printJobs)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(children: [
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(8), border: Border.all(color: cardBorder)),
                  child: Icon(job.isPdf ? Icons.picture_as_pdf_rounded : Icons.image_outlined,
                      color: job.isPdf ? const Color(0xFFDC2626) : primaryDark, size: 22),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(AppText.t('tracking.print', 'Print: {file_name}', {'file_name': job.fileName}),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: tColor)),
                    Text(job.summary, style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
                  ]),
                ),
                Text(_rs(job.lineTotal), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w700, color: tColor)),
              ]),
            ),
          for (final item in (_showAllItems ? o.items : o.items.take(_itemsPreview)))
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: Row(children: [
                Container(
                  width: 46,
                  height: 46,
                  clipBehavior: Clip.antiAlias,
                  decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(8), border: Border.all(color: cardBorder)),
                  child: item.imageUrl.isNotEmpty
                      ? CustomNetworkImage(url: item.imageUrl, fit: BoxFit.contain)
                      : const Icon(Icons.image_outlined, color: grey70, size: 20),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(item.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: tColor)),
                    Text(AppText.t('tracking.qty', '{unit}Qty {quantity}', {'unit': item.unit.isNotEmpty ? '${item.unit} · ' : '', 'quantity': item.quantity}),
                        style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
                  ]),
                ),
                Text(_rs(item.offerPrice * item.quantity),
                    style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w700, color: tColor)),
              ]),
            ),
          if (o.removedItems.isNotEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(color: const Color(0xFFFFFBEB), borderRadius: BorderRadius.circular(10)),
              child: Text(AppText.t('tracking.removed_by_the_store_out_of_stock', 'Removed by the store (out of stock): {value}', {'value': o.removedItems.join(', ')}),
                  style: GoogleFonts.poppins(fontSize: 12, color: tColor4)),
            ),
        ]),
      );

  Widget _billCard(TrackedOrder o) {
    final String paymentLine;
    if (o.paymentMethod == 'ONLINE') {
      paymentLine = o.paid ? 'Paid online' : 'Online payment pending';
    } else if (o.paymentMethod == 'WALLET') {
      paymentLine = 'Paid from ClikGett Cash';
    } else if (o.paid && o.paidVia == 'UPI') {
      paymentLine = 'Paid via UPI at the door';
    } else {
      paymentLine = o.status == OrderStatus.delivered ? 'Paid on delivery' : 'Pay on delivery (cash / UPI)';
    }
    return _card(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _title('Bill details'),
        _row('Items total', _rs(o.subTotal)),
        if (o.discount > 0) _row('Discount${o.promoCode != null ? ' (${o.promoCode})' : ''}', '-${_rs(o.discount)}', green: true),
        if (o.welcomeDiscount > 0)
          _row('Welcome offer${o.welcomeStep != null ? ' (order ${o.welcomeStep})' : ''}', '-${_rs(o.welcomeDiscount)}', green: true),
        if (o.welcomeCashback > 0)
          _row(o.welcomeCashbackPaid ? 'Welcome cashback (added to wallet)' : 'Welcome cashback (after delivery)', _rs(o.welcomeCashback), green: true),
        _row('Delivery fee', o.deliveryFee <= 0 ? 'FREE' : _rs(o.deliveryFee), green: o.deliveryFee <= 0),
        if (o.tip > 0) _row('Delivery partner tip', _rs(o.tip)),
        if (o.walletUsed > 0) _row('Paid from ClikGett Cash', '-${_rs(o.walletUsed)}', green: true),
        const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Divider(height: 1, color: cardBorder)),
        _row(o.paymentMethod == 'COD' && !o.paid && o.status != OrderStatus.delivered ? 'To pay' : 'Total', _rs(o.grandTotal), bold: true),
        const SizedBox(height: 6),
        Row(children: [
          const Icon(Icons.payments_outlined, size: 16, color: tColor3),
          const SizedBox(width: 6),
          Text(paymentLine, style: GoogleFonts.poppins(fontSize: 12, color: tColor3)),
        ]),
      ]),
    );
  }

  Widget _row(String label, String value, {bool green = false, bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Expanded(
            child: Text(label,
                style: GoogleFonts.poppins(fontSize: bold ? 14.5 : 13, fontWeight: bold ? FontWeight.w700 : FontWeight.w400, color: bold ? tColor : tColor4)),
          ),
          Text(value,
              style: GoogleFonts.poppins(
                  fontSize: bold ? 15 : 13, fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: green ? primaryDark : tColor)),
        ]),
      );

  Widget _addressCard(TrackedOrder o) => _card(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _title('Delivery address'),
          Text(o.address.isNotEmpty ? o.address : '—', style: GoogleFonts.poppins(fontSize: 12.5, color: tColor4)),
          if (o.instructions.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(spacing: 6, runSpacing: 6, children: [
              for (final i in o.instructions)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(20)),
                  child: Text(i, style: GoogleFonts.poppins(fontSize: 11.5, color: tColor4)),
                ),
            ]),
          ],
        ]),
      );

  Widget _actions(TrackedOrder o) {
    final finalStatus = OrderStatus.isFinal(o.status);
    return Column(children: [
      if (finalStatus)
        SizedBox(
          width: double.infinity,
          height: 48,
          child: ElevatedButton.icon(
            style: ElevatedButton.styleFrom(
              backgroundColor: primary,
              foregroundColor: white,
              elevation: 0,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            onPressed: _busy ? null : () => _reorder(o),
            icon: const Icon(Icons.replay_rounded),
            label: Text(AppText.t('tracking.order_again', 'Order again'), style: GoogleFonts.poppins(fontWeight: FontWeight.w700)),
          ),
        ),
      const SizedBox(height: 8),
      Row(children: [
        if (!OrderStatus.isCancelled(o.status))
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(foregroundColor: tColor4, side: const BorderSide(color: cardBorder)),
              onPressed: () => _openInvoice(o),
              icon: const Icon(Icons.receipt_long_outlined, size: 18),
              label: Text(AppText.t('tracking.invoice', 'Invoice')),
            ),
          ),
        if (o.status == OrderStatus.delivered) ...[
          const SizedBox(width: 8),
          Expanded(
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(foregroundColor: tColor4, side: const BorderSide(color: cardBorder)),
              onPressed: () => _rate(o),
              icon: const Icon(Icons.star_outline_rounded, size: 18),
              label: Text(AppText.t('tracking.rate_order', 'Rate order')),
            ),
          ),
        ],
        const SizedBox(width: 8),
        Expanded(
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(foregroundColor: tColor4, side: const BorderSide(color: cardBorder)),
            onPressed: _openHelp,
            icon: const Icon(Icons.support_agent_rounded, size: 18),
            label: Text(AppText.t('tracking.help', 'Help')),
          ),
        ),
      ]),
    ]);
  }
}

/// "Why are you cancelling?": pick a reason; "Other" opens a description box in the same sheet.
class _CancelReasonSheet extends StatefulWidget {
  const _CancelReasonSheet();

  @override
  State<_CancelReasonSheet> createState() => _CancelReasonSheetState();
}

class _CancelReasonSheetState extends State<_CancelReasonSheet> {
  static const _reasons = ['Ordered by mistake', 'Want to change items', 'Delivery is taking too long', 'Found a better price'];
  bool _other = false;
  final _text = TextEditingController();
  final _form = GlobalKey<FormState>();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
            child: Text(AppText.t('tracking.why_are_you_cancelling', 'Why are you cancelling?'), style: GoogleFonts.poppins(fontSize: 16, fontWeight: FontWeight.w700, color: tColor)),
          ),
          for (final r in _reasons)
            ListTile(
              title: Text(r, style: GoogleFonts.poppins(fontSize: 14, color: tColor4)),
              trailing: const Icon(Icons.chevron_right_rounded, color: grey70),
              onTap: () => Navigator.pop(context, r),
            ),
          ListTile(
            title: Text(AppText.t('tracking.other', 'Other'), style: GoogleFonts.poppins(fontSize: 14, color: tColor4, fontWeight: _other ? FontWeight.w600 : FontWeight.w400)),
            trailing: Icon(_other ? Icons.keyboard_arrow_down_rounded : Icons.chevron_right_rounded, color: grey70),
            onTap: () => setState(() => _other = true),
          ),
          if (_other)
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Form(
                key: _form,
                child: Column(children: [
                  TextFormField(
                    controller: _text,
                    autofocus: true,
                    maxLines: 3,
                    minLines: 2,
                    maxLength: 200,
                    textCapitalization: TextCapitalization.sentences,
                    style: GoogleFonts.poppins(fontSize: 14),
                    decoration: InputDecoration(
                      hintText: AppText.t('tracking.tell_us_why_you_are_cancelling', 'Tell us why you are cancelling'),
                      hintStyle: GoogleFonts.poppins(fontSize: 13, color: grey70),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
                      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: primary, width: 1.5)),
                    ),
                    validator: (v) => V.text(v, 'the reason', min: 5, max: 200),
                  ),
                  const SizedBox(height: 4),
                  SizedBox(
                    width: double.infinity,
                    height: 48,
                    child: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: red, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                      onPressed: () {
                        if (_form.currentState!.validate()) Navigator.pop(context, 'Other: ${_text.text.trim()}');
                      },
                      child: Text(AppText.t('tracking.cancel_order', 'Cancel order'), style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w600)),
                    ),
                  ),
                ]),
              ),
            ),
        ]),
      ),
    );
  }
}
