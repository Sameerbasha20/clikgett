import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/number_format.dart';
import 'package:fav_app/new/Services/order_tracking_services.dart';
// ignore_for_file: prefer_const_constructors
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/imageslist.dart';
import 'package:fav_app/new/Constants/network_image.dart';
import 'package:fav_app/new/Constants/static_loader.dart';
import 'package:fav_app/new/Constants/textStyles.dart';
import 'package:fav_app/new/Controllers/orders_controller.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Orders/OrderDetails.dart';
import 'package:fav_app/new/NewModel/photo_order_model.dart';
import 'package:fav_app/new/NewScreens/PhotoOrders/PhotoOrderProposalScreen.dart';
import 'package:fav_app/new/Services/photo_orders_service.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:lottie/lottie.dart';
import 'package:responsive_sizer/responsive_sizer.dart';

import '../../../../../old/Models/Orders/orders.dart';

class CurrentOrders extends StatefulWidget {
  const CurrentOrders({super.key});

  @override
  State<CurrentOrders> createState() => _CurrentOrdersState();
}

class _CurrentOrdersState extends State<CurrentOrders> {
  /// Photo orders the store is still reviewing (not yet an order). Placed ones
  /// are regular orders and show below with a "Photo order" label.
  List<PhotoOrderModel> _photoRequests = [];
  static const _openPhotoStatuses = {'PENDING', 'UNDER_REVIEW', 'PROPOSAL_DRAFT', 'AWAITING_CUSTOMER_CONFIRMATION'};

  @override
  initState() {
    super.initState();
    ordersController.getcurrentorder(context: context);
    _loadPhotoRequests();
  }

  Future<void> _loadPhotoRequests() async {
    try {
      final list = await PhotoOrdersService.getMyPhotoOrders();
      if (!mounted) return;
      setState(() => _photoRequests = list.where((p) => _openPhotoStatuses.contains(p.requestStatus)).toList());
    } catch (_) {/* the regular orders still show */}
  }

  String _photoStatusText(String? status) {
    switch (status) {
      case 'AWAITING_CUSTOMER_CONFIRMATION':
        return 'Items ready · tap to confirm your order';
      case 'UNDER_REVIEW':
      case 'PROPOSAL_DRAFT':
        return 'We are picking items from your list';
      default:
        return 'Sent · waiting for the store to review';
    }
  }

  Widget _listHeading(String title, int count) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 6, 4, 8),
        child: Row(children: [
          Text(title, style: GoogleFonts.poppins(fontSize: 14.sp, fontWeight: FontWeight.w800, color: tColor)),
          const SizedBox(width: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
            decoration: BoxDecoration(color: primaryGhost, borderRadius: BorderRadius.circular(10)),
            child: Text('$count', style: GoogleFonts.poppins(fontSize: 11.sp, fontWeight: FontWeight.w700, color: primaryDark)),
          ),
        ]),
      );

  Widget _photoRequestCard(PhotoOrderModel p) {
    final needsAction = p.requestStatus == 'AWAITING_CUSTOMER_CONFIRMATION';
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () async {
        await Get.to(() => PhotoOrderProposalScreen(requestId: p.requestID ?? 0));
        _loadPhotoRequests();
        if (mounted) ordersController.getcurrentorder(context: context);
      },
      child: Container(
        margin: EdgeInsets.only(bottom: 1.5.h),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: needsAction ? primary : cardBorder, width: needsAction ? 1.4 : 1),
          boxShadow: softCardShadow,
        ),
        child: Row(children: [
          Container(
            height: 60,
            width: 60,
            decoration: BoxDecoration(color: primaryGhost, borderRadius: BorderRadius.circular(12)),
            child: const Icon(Icons.photo_camera_rounded, color: primaryDark, size: 28),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(AppText.t('orders.photo_order', 'Photo order'), style: GoogleFonts.poppins(fontSize: 13.sp, fontWeight: FontWeight.w800, color: tColor)),
              Text(_photoStatusText(p.requestStatus),
                  style: GoogleFonts.poppins(
                      fontSize: 13.sp, fontWeight: FontWeight.w500, color: needsAction ? primaryDark : Colors.orange.shade700)),
              if ((p.grandTotal ?? 0) > 0)
                Text('${money(p.grandTotal)}', style: GoogleFonts.poppins(fontSize: 12.sp, color: tColor3)),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, color: grey70),
        ]),
      ),
    );
  }

  final OrdersController ordersController = Get.find();

  @override
  Widget build(BuildContext context) {
    return Scaffold(
        backgroundColor: bg1,
        body: GetBuilder<OrdersController>(
          id: 'orders',
          builder: (controller) => ordersController.isLoading.isTrue
              ? const CustomLoader(kind: SkeletonKind.cards)
              : ordersController.orders.isEmpty && _photoRequests.isEmpty
                  ? emptyWidget()
                  : RefreshIndicator(
                      onRefresh: () async {
                        _loadPhotoRequests();
                        await ordersController.getcurrentorder(
                            context: context);
                      },
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
                        padding: EdgeInsets.symmetric(horizontal: 4.w, vertical: 1.5.h),
                        children: [
                          if (ordersController.orders.isNotEmpty) ...[
                            if (_photoRequests.isNotEmpty) _listHeading('Orders', ordersController.orders.length),
                            for (final orders in ordersController.orders) ordersBody(orders: orders, context: context),
                          ],
                          if (_photoRequests.isNotEmpty) ...[
                            _listHeading('Photo orders', _photoRequests.length),
                            for (final p in _photoRequests) _photoRequestCard(p),
                          ],
                        ],
                      ),
                    ),
        ));
  }

  Widget emptyWidget() {
    return Container(
      padding: EdgeInsets.all(7.w),
      alignment: Alignment.center,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Image.asset(
            orderEmptyBanner,
            width: 80.w,
            height: 30.h,
            fit: BoxFit.contain,
          ),
          SizedBox(
            height: 1.h,
          ),
          Text(
            AppText.t('orders.no_orders_found', 'No orders found'),
            style:
                GoogleFonts.poppins(fontSize: 18.sp, fontWeight: FontWeight.w600, color: tColor),
            textAlign: TextAlign.center,
          ),
          Padding(
            padding: EdgeInsets.fromLTRB(5.w, 1.h, 5.w, 10.h),
            child: Text(
              AppText.t('orders.looks_like_you_haven_t_made_your', 'Looks like you haven’t made your order yet'),
              style: GoogleFonts.poppins(
                fontWeight: FontWeight.w400,
                fontSize: 14.sp,
                color: tColor3,
              ),
              textAlign: TextAlign.center,
            ),
          ),
        ],
      ),
    );
  }

  Widget listTile(
      {required String image,
      required String itemsNames,
      required String type,
      required var orderid,
      required var total,
      required String status,
      required Function() trackOrder}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
                flex: 2,
                child: Container(
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                        color: bg1, borderRadius: BorderRadius.circular(0.5.h)),
                    clipBehavior: Clip.antiAliasWithSaveLayer,
                    padding: EdgeInsets.all(0.5.h),
                    child: CustomNetworkImage(url: image))),
            SizedBox(
              width: 1.w,
            ),
            Expanded(
                flex: 7,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      itemsNames,
                      style: GoogleFonts.poppins(fontSize: 14),
                    ),
                    SizedBox(
                      height: 0.5.h,
                    ),
                    customText(
                      text: type,
                      fontSize: 14.sp,
                      color: black.withOpacity(0.50),
                    ),
                  ],
                )),
          ],
        ),
        SizedBox(
          height: 1.h,
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            customText(
              text: AppText.t('orders.order_id', 'Order ID'),
              fontWeight: FontWeight.w600,
              color: black.withOpacity(0.70),
            ),
            customText(
              text: "#$orderid",
              fontWeight: FontWeight.w600,
            ),
          ],
        ),
        SizedBox(
          height: 1.h,
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            customText(
              text: AppText.t('orders.total_product', 'Total Product'),
              fontWeight: FontWeight.w600,
              color: black.withOpacity(0.70),
            ),
            Text(money(total),
                style: robotocustomTextstyle(
                  fontWeight: FontWeight.w600,
                )),
          ],
        ),
        SizedBox(
          height: 1.h,
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            customText(
              text: AppText.t('orders.status', 'Status'),
              fontWeight: FontWeight.w600,
              color: black.withOpacity(0.70),
            ),
            customText(
              text: status,
              color: primary,
              fontWeight: FontWeight.w600,
            ),
          ],
        ),
        SizedBox(
          height: 1.h,
        ),
        InkWell(
          child: Text(
            AppText.t('orders.track_my_order', 'Track My Order'),
            style: customTextstyle(
                color: green,
                fontWeight: FontWeight.w600,
                textDecoration: TextDecoration.underline),
            textAlign: TextAlign.left,
          ),
          onTap: trackOrder,
        ),
        SizedBox(
          height: 1.h,
        ),
        Divider(
          thickness: 1.5,
          color: black.withOpacity(0.05),
        ),
        SizedBox(
          height: 3.h,
        ),
      ],
    );
  }
}

Widget ordersBody(
    {bool isPast = false, required Order orders, required context}) {
  String statusText = getOrderStatusText(orders.orderStatus ?? 0);
  Color statusColor = tColor2;

  if (orders.orderStatus == 1) {
    statusColor = primary;
    statusText = 'Delivered on ${DateFormat("dd MMM, hh:mm a").format(orders.deliveredCancelleddatetime ?? DateTime.now())}';
  } else if (orders.orderStatus == OrderStatus.packing || orders.orderStatus == OrderStatus.assigned) {
    statusColor = Colors.orange.shade700;
  } else if (orders.orderStatus == OrderStatus.outForDelivery || orders.orderStatus == OrderStatus.arrived) {
    statusColor = Colors.blue.shade700;
  } else if (OrderStatus.isCancelled(orders.orderStatus ?? 0)) {
    statusColor = Colors.red.shade600;
    statusText = 'Cancelled on ${DateFormat("dd MMM, hh:mm a").format(orders.deliveredCancelleddatetime ?? DateTime.now())}';
  }

  return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () {
        Navigator.push(
            context,
            MaterialPageRoute(
                builder: (_) => OrderDetailsScreen(
                      isPastOrders: isPast,
                      orderNo: orders.orderId ?? 0,
                    )));
      },
      child: Container(
        margin: EdgeInsets.only(bottom: 1.5.h),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: cardBorder, width: 1),
          boxShadow: softCardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Order ID + Grand Total
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: Color(0xFFF1F5F9),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    AppText.t('orders.order', 'Order #{order_sequence}', {'order_sequence': orders.OrderSequence}),
                    style: GoogleFonts.poppins(
                      fontSize: 13.5.sp,
                      fontWeight: FontWeight.w600,
                      color: tColor,
                    ),
                  ),
                ),
                Text(
                  '${money(orders.grandTotal)}',
                  style: GoogleFonts.poppins(
                    fontSize: 16.5.sp,
                    fontWeight: FontWeight.w700,
                    color: tColor,
                  ),
                ),
              ],
            ),
            if (orders.orderStatus == OrderStatus.cancelledByStore)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(top: 10),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(color: redLight, borderRadius: BorderRadius.circular(10)),
                child: Text(
                  AppText.t('orders.cancelled_by_store', 'Cancelled by store: {value}', {'value': (orders.cancellationReason ?? '').trim().isEmpty || orders.cancellationReason == 'NA' ? 'The store could not complete this order.' : orders.cancellationReason!.trim()}),
                  style: GoogleFonts.poppins(fontSize: 12.5, fontWeight: FontWeight.w600, color: red),
                ),
              ),
            const SizedBox(height: 14),

            // Thumbnail | Status Text | Status Icon / Animation
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Container(
                    height: 60,
                    width: 60,
                    decoration: BoxDecoration(
                      color: Color(0xFFF8FAFC),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: cardBorder, width: 0.8),
                    ),
                    padding: const EdgeInsets.all(4),
                    child: orders.productImages.isEmpty && orders.hasPrints
                        ? const Icon(Icons.print_rounded, color: primaryDark, size: 30)
                        : CustomNetworkImage(
                            url: orders.productImages.isNotEmpty ? (orders.productImages.first ?? '') : '',
                            fit: BoxFit.contain,
                          ),
                  ),
                ),
                const SizedBox(width: 14),

                // Center: Status Text
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (orders.isPhotoOrder || orders.hasPrints)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 2),
                          child: Text(
                            [if (orders.isPhotoOrder) 'Photo order', if (orders.hasPrints) 'Print order'].join(' · '),
                            style: GoogleFonts.poppins(fontSize: 13.sp, fontWeight: FontWeight.w800, color: tColor),
                          ),
                        ),
                      Text(
                        statusText,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.poppins(
                          fontSize: 13.5.sp,
                          fontWeight: FontWeight.w500,
                          color: statusColor,
                          height: 1.3,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        AppText.t('orders.tap_to_view_details', 'Tap to view details'),
                        style: GoogleFonts.poppins(
                          fontSize: 12.sp,
                          color: tColor3,
                          fontWeight: FontWeight.w400,
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(width: 8),

                // Right: Status Icon / Lottie
                orders.orderStatus == 1
                    ? Icon(Icons.check_circle_rounded,
                        color: primary, size: 28)
                    : OrderStatus.isCancelled(orders.orderStatus ?? 0)
                        ? Icon(Icons.cancel_rounded,
                            color: Colors.red.shade600, size: 28)
                        : Lottie.asset(
                            'Assets/Images/Homepage/newBike.json',
                            width: 48,
                            height: 48,
                            fit: BoxFit.cover,
                          ),
              ],
            ),
          ],
        ),
      ));
}

String getOrderStatusText(int status) => OrderStatus.message(status);
