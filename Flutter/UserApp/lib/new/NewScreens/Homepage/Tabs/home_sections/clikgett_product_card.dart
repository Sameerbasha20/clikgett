import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/NewScreens/Widgets/price_compare_tag.dart';
import 'package:fav_app/new/NewScreens/Deals/unlock_price_tag.dart';
import 'package:fav_app/new/Services/unlock_deals_service.dart';
import 'package:fav_app/new/Constants/stock_helper.dart';
import 'package:fav_app/new/Constants/number_format.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/network_image.dart';
import 'package:fav_app/new/Controllers/cart_controller.dart';
import 'package:fav_app/new/NewScreens/Auth/Login.dart';
import 'package:fav_app/new/NewScreens/Homepage/ItemDescription.dart';
import 'package:fav_app/new/NewScreens/Widgets/customToast.dart';
import 'package:fav_app/new/Services/common/common_services.dart';
import 'package:fav_app/old/Models/Home/home_model.dart' as homeModel;
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';

/// The one product card used across Home, Categories, Search and similar-product
/// rails. One tap on ADD puts a single unit in the cart; the button then turns into
/// a -/+ stepper. Products with several pack sizes get a size picker.
class ClikgettProductCard extends StatefulWidget {
  final homeModel.BestItem product;

  /// Fixed width for horizontal rails; null fills the available width (grids).
  final double? width;
  final VoidCallback? onTap;

  const ClikgettProductCard({
    Key? key,
    required this.product,
    this.width = 156,
    this.onTap,
  }) : super(key: key);

  /// Builds a card from the backend's product JSON (Products row + ProductVariants).
  factory ClikgettProductCard.fromJson(Map<String, dynamic> json, {Key? key, double? width = 156, VoidCallback? onTap}) =>
      ClikgettProductCard(key: key, product: homeModel.BestItem.fromJson(json), width: width, onTap: onTap);

  /// Height a card needs: 110 image + name (2 lines), pack size, an offer tag and the
  /// price row, scaled with the phone's text size. Rails and grids use this so cards
  /// have no empty space.
  static double heightFor(BuildContext context) {
    final scale = MediaQuery.textScalerOf(context).scale(1);
    return 110 + 15 + (30 + 2 + 17 + 19) * scale + (36 * scale < 32 ? 32 : 36 * scale) + 2;
  }

  @override
  State<ClikgettProductCard> createState() => _ClikgettProductCardState();
}

class _ClikgettProductCardState extends State<ClikgettProductCard> {
  final CartController cartController = Get.find<CartController>();
  homeModel.ProductVariant? selectedVariant;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final variants = widget.product.productVariants ?? [];
    // Prefer the first in-stock pack size.
    selectedVariant = variants.firstWhereOrNull((v) => (v.availableQty ?? 0) > 0) ?? (variants.isEmpty ? null : variants.first);
  }

  double get _regularPrice => selectedVariant?.offerPrice ?? selectedVariant?.price ?? 0.0;

  /// Flash-sale price while a sale runs (same price the cart charges).
  double? get _dealPrice {
    final sale = selectedVariant?.salePrice;
    return widget.product.deal != null && sale != null && sale < _regularPrice ? sale : null;
  }

  double get _sellingPrice => homeModel.sellingPriceOf(widget.product, selectedVariant);

  /// The signed-in member's price when it is what the cart charges.
  double? get _memberPrice {
    final m = selectedVariant?.memberPrice;
    return m != null && m > 0 && m < _regularPrice && m <= _sellingPrice ? m : null;
  }

  /// "₹80 with Gold Membership" for customers who aren't members (or on another plan).
  String? get _memberHint {
    final offer = widget.product.memberOffer;
    if (offer == null || _memberPrice != null || offer.price <= 0 || offer.price >= _sellingPrice) return null;
    return '${money(offer.price)} with ${offer.planName}';
  }

  /// Best bulk offer for the selected pack, e.g. "Buy 2 for ₹356" or "Buy 5+ @ ₹40 each".
  String? get _bulkHint {
    final v = selectedVariant;
    if (v == null) return null;
    homeModel.BulkTier? best;
    for (final t in widget.product.bulkTiers) {
      if (t.variantId != null && t.variantId != v.variantId) continue;
      if (t.minQuantity < 2 || t.unitPrice >= _sellingPrice) continue;
      if (best == null || t.unitPrice < best.unitPrice) best = t;
    }
    if (best != null) {
      return best.isBundle
          ? 'Buy ${best.minQuantity} for ${money(best.price)}'
          : 'Buy ${best.minQuantity}+ @ ${money(best.price)} each';
    }
    final buy2 = v.buy2Price;
    if (buy2 != null && buy2 > 0 && buy2 < _sellingPrice) return 'Buy 2 @ ${money(buy2)} each';
    return null;
  }

  /// Max saver: the normal single price, then every buy-more quantity with its total
  /// (e.g. 1 = 150, 2 = 280, 3 = 400). Empty when the pack has no buy-more price.
  List<_SaverOption> get _saverOptions {
    final v = selectedVariant;
    if (v == null) return const [];
    final single = _sellingPrice;
    final mrp = _mrp > single ? _mrp : single;
    final byQty = <int, _SaverOption>{1: _SaverOption(1, single, mrp)};
    for (final t in widget.product.bulkTiers) {
      if (t.variantId != null && t.variantId != v.variantId) continue;
      final n = t.minQuantity;
      if (n < 2) continue;
      final total = t.isBundle ? t.price : t.price * n;
      if (total >= single * n) continue;
      if (byQty[n] == null || total < byQty[n]!.total) byQty[n] = _SaverOption(n, total, mrp * n, perItem: !t.isBundle);
    }
    final b2 = v.buy2Price;
    if (b2 != null && b2 > 0 && b2 < single && byQty[2] == null) byQty[2] = _SaverOption(2, b2 * 2, mrp * 2);
    final list = byQty.values.where((o) => o.quantity <= (_maxAllowed > 0 ? _maxAllowed : 99)).toList()
      ..sort((a, b) => a.quantity.compareTo(b.quantity));
    return list.length < 2 ? const [] : list;
  }

  /// Bottom sheet: pick how many; the cart is set to that quantity.
  Future<void> _openMaxSaver() async {
    final options = _saverOptions;
    if (options.isEmpty) return;
    final inCart = cartController.cartItems
            .firstWhereOrNull((c) => c.productId == widget.product.productId && c.variantId == selectedVariant?.variantId)
            ?.quantity ??
        0;
    final picked = await showModalBottomSheet<int>(
      context: context,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Center(
              child: Container(width: 40, height: 4, decoration: BoxDecoration(color: cardBorder, borderRadius: BorderRadius.circular(2))),
            ),
            const SizedBox(height: 12),
            Row(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  gradient: const LinearGradient(colors: [Color(0xFFF97316), Color(0xFFEA580C)]),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(AppText.t('card.buy_more_save_more', 'BUY MORE, SAVE MORE'), style: GoogleFonts.poppins(fontSize: 11, fontWeight: FontWeight.w800, color: white)),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(widget.product.productName ?? '',
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: tColor)),
              ),
            ]),
            Padding(
              padding: const EdgeInsets.only(top: 4, bottom: 10),
              child: Text(AppText.t('card.buy_more_pay_less_per_pack', 'Buy more, pay less per pack{each}', {'each': _packSize.isNotEmpty ? ' · $_packSize each' : ''}),
                  style: GoogleFonts.poppins(fontSize: 12, color: tColor3)),
            ),
            for (final o in options)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Material(
                  color: o.quantity == inCart ? primaryGhost : white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: BorderSide(color: o.quantity == inCart ? primary : cardBorder, width: o.quantity == inCart ? 1.6 : 1),
                  ),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => Navigator.pop(ctx, o.quantity),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                      child: Row(children: [
                        Container(
                          width: 40,
                          height: 40,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(10)),
                          child: Text('×${o.quantity}', style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w800, color: tColor)),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Text(AppText.t('card.buy', 'Buy {quantity}', {'quantity': o.quantity}), style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w600, color: tColor)),
                            Text(AppText.t('card.each', '{quantity} each', {'quantity': shelfPrice(o.total / o.quantity)}),
                                style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
                          ]),
                        ),
                        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text(shelfPrice(o.total), style: GoogleFonts.poppins(fontSize: 15.5, fontWeight: FontWeight.w800, color: tColor)),
                          if (o.quantity > 1 && options.first.total * o.quantity - o.total > 0.5)
                            Text(AppText.t('card.save', 'Save {total}', {'total': shelfPrice(options.first.total * o.quantity - o.total)}),
                                style: GoogleFonts.poppins(fontSize: 11.5, fontWeight: FontWeight.w700, color: primaryDark)),
                        ]),
                        if (o.quantity == inCart) ...[
                          const SizedBox(width: 8),
                          const Icon(Icons.check_circle_rounded, color: primary, size: 20),
                        ],
                      ]),
                    ),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
    if (picked != null && picked != inCart && mounted) await _setQuantity(picked);
  }

  String get _imageUrl {
    final images = widget.product.productImages;
    return (images.isNotEmpty ? images.first : widget.product.imageUrl) ?? '';
  }

  /// V2: choose how many before adding to the cart (also opens from the number on the stepper).
  Future<void> _openQuantitySheet() async {
    if (_busy || selectedVariant == null) return;
    if (!await _ensureLoggedIn()) return;
    if (!mounted) return;
    final inCart = cartController.cartItems
            .firstWhereOrNull((c) => c.productId == widget.product.productId && c.variantId == selectedVariant?.variantId)
            ?.quantity ??
        0;
    final max = _maxAllowed;
    if (max <= 0) return;
    final unit = _memberPrice ?? _dealPrice ?? _sellingPrice;
    final saver = _memberPrice != null || _dealPrice != null ? const <_SaverOption>[] : _saverOptions;
    var qty = inCart > 0 ? inCart : 1;
    final picked = await showModalBottomSheet<int>(
      context: context,
      backgroundColor: white,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          // Best buy-more total for this quantity, if there is one.
          final tier = saver.where((o) => o.quantity == qty).firstOrNull;
          final total = tier?.total ?? unit * qty;
          final saving = unit * qty - total;
          Widget stepButton(IconData icon, bool enabled, VoidCallback onTap) => Material(
                color: enabled ? primary : bg3,
                borderRadius: BorderRadius.circular(12),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: enabled ? onTap : null,
                  child: SizedBox(width: 48, height: 48, child: Icon(icon, color: enabled ? white : grey70, size: 26)),
                ),
              );
          return SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
              child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Center(
                  child: Container(width: 40, height: 4, decoration: BoxDecoration(color: cardBorder, borderRadius: BorderRadius.circular(2))),
                ),
                const SizedBox(height: 14),
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(
                    width: 64,
                    height: 64,
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(color: bg1, borderRadius: BorderRadius.circular(12)),
                    child: CustomNetworkImage(url: _imageUrl, fit: BoxFit.contain),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(widget.product.productName ?? '',
                          maxLines: 2, overflow: TextOverflow.ellipsis, style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: tColor)),
                      if (_packSize.isNotEmpty) Text(_packSize, style: GoogleFonts.poppins(fontSize: 12, color: tColor3)),
                      Text(AppText.t('card.price_each', '{price} each', {'price': money(unit)}),
                          style: GoogleFonts.poppins(fontSize: 12.5, fontWeight: FontWeight.w600, color: primaryDark)),
                    ]),
                  ),
                ]),
                const SizedBox(height: 18),
                Text(AppText.t('card.choose_quantity', 'Choose quantity'), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600, color: tColor3)),
                const SizedBox(height: 8),
                Row(children: [
                  stepButton(Icons.remove_rounded, qty > (inCart > 0 ? 0 : 1), () => setSheet(() => qty--)),
                  Expanded(
                    child: Column(children: [
                      Text('$qty', style: GoogleFonts.poppins(fontSize: 26, fontWeight: FontWeight.w800, color: tColor)),
                      if (qty >= max)
                        Text(AppText.t('card.max_for_this_order', 'Most you can order: {max}', {'max': max}),
                            style: GoogleFonts.poppins(fontSize: 11, color: tColor3)),
                    ]),
                  ),
                  stepButton(Icons.add_rounded, qty < max, () => setSheet(() => qty++)),
                ]),
                if (saver.length > 1) ...[
                  const SizedBox(height: 10),
                  Wrap(spacing: 8, runSpacing: 6, children: [
                    for (final o in saver.where((o) => o.quantity > 1))
                      ChoiceChip(
                        label: Text(AppText.t('card.buy_for', 'Buy {quantity} for {total}', {'quantity': o.quantity, 'total': money(o.total)})),
                        selected: qty == o.quantity,
                        onSelected: (_) => setSheet(() => qty = o.quantity),
                        selectedColor: primaryGhost,
                        labelStyle: GoogleFonts.poppins(fontSize: 12, fontWeight: FontWeight.w600, color: tColor),
                      ),
                  ]),
                ],
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: qty == 0 ? red : primary, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
                    onPressed: () => Navigator.pop(ctx, qty),
                    child: Text(
                      qty == 0
                          ? AppText.t('card.remove_from_cart', 'Remove from cart')
                          : inCart > 0
                              ? AppText.t('card.update_cart_total', 'Update cart · {total}', {'total': money(total)})
                              : AppText.t('card.add_to_cart_total', 'Add to cart · {total}', {'total': money(total)}),
                      style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: white),
                    ),
                  ),
                ),
                if (saving > 0.5)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Center(
                      child: Text(AppText.t('card.you_save', 'You save {amount}', {'amount': money(saving)}),
                          style: GoogleFonts.poppins(fontSize: 12, fontWeight: FontWeight.w700, color: primaryDark)),
                    ),
                  ),
              ]),
            ),
          );
        },
      ),
    );
    if (picked != null && picked != inCart && mounted) await _setQuantity(picked);
  }

  /// "till 12 AM" today/tonight, otherwise "till 20 Oct".
  String get _dealEnds {
    final end = widget.product.deal?.endsAt;
    if (end == null) return 'limited time';
    final now = DateTime.now();
    final endsTonight = end.difference(DateTime(now.year, now.month, now.day)).inHours <= 24;
    if (endsTonight) {
      final h = end.hour % 12 == 0 ? 12 : end.hour % 12;
      final m = end.minute == 0 ? '' : ':${end.minute.toString().padLeft(2, '0')}';
      return 'till $h$m ${end.hour < 12 ? 'AM' : 'PM'}';
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return 'till ${end.day} ${months[end.month - 1]}';
  }
  double get _mrp => selectedVariant?.price ?? _sellingPrice;

  int get _discountPercent {
    return shelfDiscountPercent(_mrp, _sellingPrice);
  }

  bool get _isOutOfStock {
    if (selectedVariant == null) return true;
    return (selectedVariant!.availableQty ?? 0) <= 0 || (selectedVariant!.maxQty ?? 0) <= 0;
  }

  int get _maxAllowed {
    final avail = selectedVariant?.availableQty ?? 0;
    final maxQ = selectedVariant?.maxQty ?? avail;
    return avail < maxQ ? avail : maxQ;
  }

  /// 1-5 in stock: shown on the card so customers know to hurry. Uses the stock itself,
  /// not the per-order limit (a limit of 5 is not "only 5 left").
  int? get _fewLeft {
    final left = selectedVariant?.availableQty ?? 0;
    return !_isOutOfStock && left > 0 && left <= StockHelper.lowStockLimit ? left : null;
  }

  /// The admin marks a product as chilled (Products.IsChilled).
  bool get _isChilled => widget.product.isChilled;

  String get _packSize => "${_fmt(selectedVariant?.metricvalue)} ${selectedVariant?.metrictype ?? ''}".trim();

  static String _fmt(double? v) {
    if (v == null) return '';
    return cleanNumber(v);
  }

  Future<bool> _ensureLoggedIn() async {
    final token = await CommonServices.getToken();
    if (token.isNotEmpty) return true;
    if (!mounted) return false;
    customToast(message: AppText.t('card.please_login_to_add_items_to_your', 'Please login to add items to your cart'));
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => Login()));
    return false;
  }

  Future<void> _setQuantity(int qty) async {
    if (_busy || selectedVariant == null) return;
    if (!await _ensureLoggedIn()) return;
    if (qty > _maxAllowed) {
      customToast(message: AppText.t('card.only_available', 'Only {max_allowed} available', {'max_allowed': _maxAllowed}));
      return;
    }
    setState(() => _busy = true);
    await cartController.updateQuantity(
      isScreenFromHome: true,
      productId: widget.product.productId ?? 0,
      variantId: selectedVariant!.variantId ?? 0,
      quantity: qty,
      isThroughProductsScreen: true,
      removeToast: true,
      categoryId: widget.product.categoryId,
      subCategoryId: widget.product.subCategoryId,
      context: context,
    );
    if (mounted) setState(() => _busy = false);
  }

  void _openDetails() {
    if (widget.onTap != null) return widget.onTap!();
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => ItemDescription(
        id: widget.product.productId ?? 0,
        title: widget.product.productName ?? '',
        percent: _discountPercent.toDouble(),
      ),
    ));
  }

  void _openVariantPicker() {
    final variants = widget.product.productVariants ?? [];
    if (variants.length <= 1) return;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(widget.product.productName ?? '',
                  maxLines: 2, overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: tColor)),
              const SizedBox(height: 4),
              Text(AppText.t('card.choose_a_pack_size', 'Choose a pack size'), style: GoogleFonts.poppins(fontSize: 12, color: grey70)),
              const SizedBox(height: 8),
              ...variants.map((v) {
                final selected = v.variantId == selectedVariant?.variantId;
                final out = (v.availableQty ?? 0) <= 0;
                final sell = homeModel.sellingPriceOf(widget.product, v);
                final mrp = v.price ?? sell;
                return InkWell(
                  onTap: out
                      ? null
                      : () {
                          setState(() => selectedVariant = v);
                          Navigator.pop(ctx);
                        },
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                    decoration: BoxDecoration(
                      color: selected ? primaryLight : white,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: selected ? primary : cardBorder, width: selected ? 1.5 : 1),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text("${_fmt(v.metricvalue)} ${v.metrictype ?? ''}".trim(),
                              style: GoogleFonts.poppins(
                                  fontSize: 14, fontWeight: FontWeight.w600, color: out ? grey70 : tColor)),
                        ),
                        if (out)
                          Text(AppText.t('card.out_of_stock', 'Out of stock'), style: GoogleFonts.poppins(fontSize: 12, color: red))
                        else ...[
                          if (shelfHasDiscount(mrp, sell))
                            Text(shelfPrice(mrp),
                                style: GoogleFonts.poppins(
                                    fontSize: 12, color: grey70, decoration: TextDecoration.lineThrough)),
                          const SizedBox(width: 6),
                          Text(shelfPrice(sell),
                              style: GoogleFonts.poppins(fontSize: 14, fontWeight: FontWeight.w700, color: tColor)),
                        ],
                      ],
                    ),
                  ),
                );
              }),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final product = widget.product;
    final images = product.productImages;
    final imageUrl = (images.isNotEmpty ? images.first : product.imageUrl) ?? '';
    final hasVariants = (product.productVariants?.length ?? 0) > 1;
    final memberPrice = _isOutOfStock ? null : _memberPrice;
    final dealPrice = _isOutOfStock || memberPrice != null ? null : _dealPrice;
    final bulkHint = _isOutOfStock || dealPrice != null || memberPrice != null ? null : (_bulkHint ?? _memberHint);
    final saverOptions = _isOutOfStock || dealPrice != null || memberPrice != null ? const <_SaverOption>[] : _saverOptions;

    return Container(
      width: widget.width,
      margin: widget.width == null ? EdgeInsets.zero : const EdgeInsets.only(right: 10, bottom: 4),
      decoration: BoxDecoration(
        color: white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: cardBorder),
      ),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: _openDetails,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Stack(
                children: [
                  Container(
                    height: 110,
                    width: double.infinity,
                    padding: const EdgeInsets.all(8),
                    decoration: const BoxDecoration(
                      color: bg1,
                      borderRadius: BorderRadius.vertical(top: Radius.circular(11)),
                    ),
                    child: Center(
                      child: Opacity(
                        opacity: _isOutOfStock ? 0.45 : 1,
                        child: CustomNetworkImage(url: imageUrl, height: 94, width: 94, fit: BoxFit.contain),
                      ),
                    ),
                  ),
                  if (_discountPercent > 0 && !_isOutOfStock)
                    Positioned(
                      top: 0,
                      left: 8,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                        decoration: const BoxDecoration(
                          color: Color(0xFF2563EB),
                          borderRadius: BorderRadius.vertical(bottom: Radius.circular(6)),
                        ),
                        child: Text(AppText.t('card.off', '{discount_percent}%\nOFF', {'discount_percent': _discountPercent}),
                            textAlign: TextAlign.center,
                            style: GoogleFonts.poppins(
                                color: white, fontSize: 11.5, height: 1.05, fontWeight: FontWeight.w800)),
                      ),
                    ),
                  if (_isChilled && !_isOutOfStock)
                    Positioned(
                      top: 6,
                      right: 6,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE0F2FE),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(color: const Color(0xFF7DD3FC)),
                        ),
                        child: Text(AppText.t('card.chilled', '🧊 Chilled'),
                            style: GoogleFonts.poppins(color: const Color(0xFF0369A1), fontSize: 9.5, fontWeight: FontWeight.w700)),
                      ),
                    ),
                  if (_fewLeft != null)
                    Positioned(
                      bottom: 6,
                      left: 6,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFFF3E0),
                          borderRadius: BorderRadius.circular(5),
                          border: Border.all(color: const Color(0xFFFFB74D), width: 0.8),
                        ),
                        child: Text(AppText.t('card.only_left', 'Only {few_left} left', {'few_left': _fewLeft}),
                            style: GoogleFonts.poppins(color: const Color(0xFFE65100), fontSize: 8.5, fontWeight: FontWeight.w600)),
                      ),
                    ),
                  if (_isOutOfStock)
                    Positioned(
                      bottom: 6,
                      left: 0,
                      right: 0,
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: tColor5, borderRadius: BorderRadius.circular(6)),
                          child: Text(AppText.t('card.out_of_stock', 'Out of stock'),
                              style: GoogleFonts.poppins(color: white, fontSize: 10, fontWeight: FontWeight.w600)),
                        ),
                      ),
                    ),
                ],
              ),
              // Name, pack size and any offer tag sit together; the price row is pinned to the
              // bottom so prices line up across a row of cards.
              Expanded(
                child: Padding(
                padding: const EdgeInsets.fromLTRB(9, 7, 9, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Pack size right under the photo; when buying more is cheaper, a
                    // "Save ₹X ▾" dropdown sits beside it and lists every quantity's price.
                    Row(children: [
                      Flexible(
                        child: GestureDetector(
                      onTap: hasVariants ? _openVariantPicker : null,
                      child: Container(
                        padding: hasVariants ? const EdgeInsets.symmetric(horizontal: 6, vertical: 1) : EdgeInsets.zero,
                        decoration: hasVariants
                            ? BoxDecoration(
                                color: bg3,
                                borderRadius: BorderRadius.circular(4),
                              )
                            : null,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(_packSize.isNotEmpty ? _packSize : '1 unit',
                                style: GoogleFonts.poppins(fontSize: 11, color: grey70, height: 1.3)),
                            if (hasVariants)
                              const Icon(Icons.keyboard_arrow_down_rounded, size: 14, color: grey70),
                          ],
                        ),
                      ),
                    ),
                      ),
                      if (saverOptions.isNotEmpty) ...[
                        const SizedBox(width: 5),
                        Flexible(child: _BuyMoreChip(onTap: _openMaxSaver, best: saverOptions.last, single: saverOptions.first.total)),
                      ],
                    ]),
                    const SizedBox(height: 3),
                    Text(product.productName ?? '',
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.poppins(
                            fontSize: 12, fontWeight: FontWeight.w600, color: tColor, height: 1.25)),
                    // One offer tag: member price, flash sale, unlock deal, bulk offer, then price compare.
                    // (Buy-more savings have their own dropdown beside the pack size.)
                    Obx(() {
                      UnlockDealsStore.page.value; // always watched, so Obx has something to follow
                      final unlockChip = memberPrice == null && dealPrice == null
                          ? UnlockPriceChip.forVariant(selectedVariant?.variantId)
                          : null;
                      final String? bulkText = saverOptions.isEmpty ? bulkHint : null;
                      final Widget? tag = memberPrice != null
                          ? const _MemberChip()
                          : dealPrice != null
                              ? _DealChip(price: dealPrice, ends: _dealEnds, limit: widget.product.deal?.maxQtyPerOrder)
                              : unlockChip ??
                                  (bulkText != null
                                      ? Text(bulkText,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: GoogleFonts.poppins(fontSize: 10, fontWeight: FontWeight.w600, color: primaryDark))
                                      : product.priceCompareLowerPct != null
                                          ? PriceCompareTag(percent: product.priceCompareLowerPct!, fontSize: 10)
                                          : null);
                      if (tag == null) return const SizedBox.shrink();
                      return Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: SizedBox(height: 16, child: tag),
                      );
                    }),
                    const Spacer(),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              // Members see their own price first, in bold, with the regular price struck through.
                              if (memberPrice != null) ...[
                                Text(shelfPrice(memberPrice),
                                    style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w800, color: primaryDark)),
                                Text(shelfPrice(_mrp > memberPrice ? _mrp : _sellingPrice),
                                    style: GoogleFonts.poppins(
                                        fontSize: 10.5, color: grey70, decoration: TextDecoration.lineThrough)),
                              ] else ...[
                              Text(shelfPrice(_sellingPrice),
                                  style: GoogleFonts.poppins(fontSize: 13.5, fontWeight: FontWeight.w700, color: tColor)),
                              if (_discountPercent > 0)
                                Text(shelfPrice(_mrp),
                                    style: GoogleFonts.poppins(
                                        fontSize: 10.5, color: grey70, decoration: TextDecoration.lineThrough)),
                              ],
                            ],
                          ),
                        ),
                        Obx(() {
                          final item = cartController.cartItems.firstWhereOrNull(
                            (c) => c.productId == product.productId && c.variantId == selectedVariant?.variantId,
                          );
                          return _CartButton(
                            quantity: item?.quantity ?? 0,
                            disabled: _isOutOfStock,
                            busy: _busy,
                            onAdd: _openQuantitySheet,
                            onEdit: _openQuantitySheet,
                            onIncrement: (q) => _setQuantity(q + 1),
                            onDecrement: (q) => _setQuantity(q - 1),
                          );
                        }),
                      ],
                    ),
                  ],
                ),
              ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// ADD button that turns into a -/+ stepper once the item is in the cart.
class _CartButton extends StatelessWidget {
  final int quantity;
  final bool disabled;
  final bool busy;
  final VoidCallback onAdd;
  final VoidCallback onEdit;
  final ValueChanged<int> onIncrement;
  final ValueChanged<int> onDecrement;

  const _CartButton({
    required this.quantity,
    required this.disabled,
    required this.busy,
    required this.onAdd,
    required this.onEdit,
    required this.onIncrement,
    required this.onDecrement,
  });

  @override
  Widget build(BuildContext context) {
    const height = 32.0;
    if (disabled) {
      return Container(
        height: height,
        width: height,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(10)),
        child: const Icon(Icons.add_rounded, size: 20, color: grey70),
      );
    }
    if (quantity <= 0) {
      // A single green "+": opens the quantity sheet.
      return Semantics(
        button: true,
        label: AppText.t('card.add_to_cart', 'Add to cart'),
        child: Material(
          color: primary,
          borderRadius: BorderRadius.circular(10),
          elevation: 1.5,
          shadowColor: primary.withOpacity(0.4),
          child: InkWell(
            onTap: busy ? null : onAdd,
            borderRadius: BorderRadius.circular(10),
            child: SizedBox(
              height: height,
              width: height,
              child: Center(
                child: busy
                    ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: white))
                    : const Icon(Icons.add_rounded, size: 22, color: white),
              ),
            ),
          ),
        ),
      );
    }
    return Container(
      height: height,
      width: 72,
      decoration: BoxDecoration(color: primary, borderRadius: BorderRadius.circular(8)),
      child: Row(
        children: [
          Expanded(
            child: InkWell(
              onTap: busy ? null : () => onDecrement(quantity),
              child: const Icon(Icons.remove_rounded, size: 16, color: white),
            ),
          ),
          busy
              ? const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2, color: white))
              : GestureDetector(
                  onTap: onEdit,
                  child: Text('$quantity', style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w700, color: white)),
                ),
          Expanded(
            child: InkWell(
              onTap: busy ? null : () => onIncrement(quantity),
              child: const Icon(Icons.add_rounded, size: 16, color: white),
            ),
          ),
        ],
      ),
    );
  }
}


/// Blinkit-style flash deal tag: "⚡ ₹19 · till 12 AM".
/// Shown when the member's own price is what the cart charges.
class _MemberChip extends StatelessWidget {
  const _MemberChip();

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFFB45309), Color(0xFFF59E0B)]),
          borderRadius: BorderRadius.circular(5),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.workspace_premium_rounded, size: 11, color: Colors.white),
          const SizedBox(width: 2),
          Text(AppText.t('card.member_price', 'Member price'),
              style: GoogleFonts.poppins(fontSize: 9.5, height: 1.6, fontWeight: FontWeight.w700, color: Colors.white)),
        ]),
      ),
    );
  }
}

class _DealChip extends StatelessWidget {
  final double price;
  final String ends;
  final int? limit;

  const _DealChip({required this.price, required this.ends, this.limit});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFF1D4ED8), Color(0xFF0EA5E9)]),
          borderRadius: BorderRadius.circular(5),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.bolt_rounded, size: 11, color: Colors.white),
          Flexible(
            child: Text(
              limit != null ? '${money(price)} · max $limit · $ends' : '${money(price)} · $ends',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.poppins(fontSize: 9.5, height: 1.6, fontWeight: FontWeight.w700, color: Colors.white),
            ),
          ),
        ]),
      ),
    );
  }
}

class _SaverOption {
  final int quantity;
  final double total;
  final double mrpTotal;
  final bool perItem;
  const _SaverOption(this.quantity, this.total, this.mrpTotal, {this.perItem = false});
}

/// "Save ₹20 ▾" beside the pack size; opens the buy-more quantity picker.
class _BuyMoreChip extends StatelessWidget {
  final VoidCallback onTap;
  final _SaverOption best;
  final double single;
  const _BuyMoreChip({required this.onTap, required this.best, required this.single});

  @override
  Widget build(BuildContext context) {
    final saving = single * best.quantity - best.total;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.only(left: 6, right: 1),
        decoration: BoxDecoration(
          color: const Color(0xFFFFF7ED),
          borderRadius: BorderRadius.circular(5),
          border: Border.all(color: const Color(0xFFFB923C)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Flexible(
            child: Text(
              saving >= 1 ? 'Save ${shelfPrice(saving)}' : 'Buy ${best.quantity}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.poppins(fontSize: 10.5, height: 1.5, fontWeight: FontWeight.w700, color: const Color(0xFFC2410C)),
            ),
          ),
          const Icon(Icons.arrow_drop_down_rounded, size: 16, color: Color(0xFFC2410C)),
        ]),
      ),
    );
  }
}

/// Product cards two per row, for list screens (category, search, section, bulk offers).
/// Each row is as tall as its taller card, so there is no empty space reserved for a
/// second name line or an offer tag that neither card in the row has; prices still line
/// up within the row.
class ProductPairRow extends StatelessWidget {
  final Widget left;
  final Widget? right;
  final double gap;

  const ProductPairRow({super.key, required this.left, this.right, this.gap = 8});

  /// Rows needed for [count] cards.
  static int rows(int count) => (count + 1) ~/ 2;

  @override
  Widget build(BuildContext context) {
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(child: left),
          SizedBox(width: gap),
          Expanded(child: right ?? const SizedBox.shrink()),
        ],
      ),
    );
  }
}

/// A horizontal rail of product cards, as tall as its tallest card (instead of a fixed
/// height that always reserves room for two name lines and an offer tag).
class ProductRail extends StatelessWidget {
  final int itemCount;
  final Widget Function(BuildContext context, int index) itemBuilder;
  final EdgeInsetsGeometry padding;
  final double gap;

  const ProductRail({
    super.key,
    required this.itemCount,
    required this.itemBuilder,
    this.padding = const EdgeInsets.symmetric(horizontal: 12),
    this.gap = 0,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: padding,
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var i = 0; i < itemCount; i++) ...[
              if (i > 0 && gap > 0) SizedBox(width: gap),
              itemBuilder(context, i),
            ],
          ],
        ),
      ),
    );
  }
}
