import 'package:fav_app/new/Services/common/app_text.dart';
import 'dart:io';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Controllers/adress_controller.dart';
import 'package:fav_app/new/Controllers/photo_orders_controller.dart';
import 'package:fav_app/new/NewScreens/Address/ManageAddress.dart';
import 'package:fav_app/new/NewScreens/PhotoOrders/PhotoOrdersListScreen.dart';
import 'package:flutter/material.dart';
import 'package:get/get.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';

/// Order by photo: the customer adds a photo of their list, types the items, or both;
/// the store matches them to the catalogue and sends a priced proposal to confirm.
class PhotoOrderUploadScreen extends StatefulWidget {
  const PhotoOrderUploadScreen({Key? key}) : super(key: key);

  @override
  State<PhotoOrderUploadScreen> createState() => _PhotoOrderUploadScreenState();
}

class _PhotoOrderUploadScreenState extends State<PhotoOrderUploadScreen> {
  final PhotoOrdersController photoController = Get.put(PhotoOrdersController());
  final AdressController addressController = Get.find();

  static const _orange = Color(0xFFEA8A0C);
  static const _orangeBg = Color(0xFFFFF7ED);
  static const _darkGreen = Color(0xFF166534);

  dynamic selectedAddress;

  @override
  void initState() {
    super.initState();
    // Default to currently selected address if available
    if (addressController.address.isNotEmpty) {
      final selectedId = addressController.selectedAdressId.value;
      selectedAddress = addressController.address.firstWhereOrNull(
            (a) => a.addressId == selectedId,
          ) ??
          addressController.address.first;
    }
  }

  TextStyle _font(double size, {FontWeight weight = FontWeight.w400, Color color = tColor, double? height}) =>
      GoogleFonts.poppins(fontSize: size, fontWeight: weight, color: color, height: height);

  // ---------------------------------------------------------------- actions

  void _typeItems() {
    final ctrl = photoController.typedItemsController;
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(AppText.t('photo.type_your_groceries', 'Type your groceries'), style: _font(17, weight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(AppText.t('photo.one_item_per_line_add_brand_size_and', 'One item per line. Add brand, size and quantity if you know them.'), style: _font(12.5, color: tColor3)),
          const SizedBox(height: 12),
          TextField(
            controller: ctrl,
            autofocus: true,
            maxLines: 8,
            minLines: 5,
            maxLength: 2000,
            textCapitalization: TextCapitalization.sentences,
            style: _font(14),
            decoration: _inputDecoration('Aashirvaad atta 5 kg\nAmul butter 100 g × 2\nTomatoes 1 kg'),
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            height: 48,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: primary,
                elevation: 0,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              onPressed: () {
                photoController.typedItems.value = ctrl.text.trim();
                Navigator.pop(ctx);
              },
              child: Text(AppText.t('photo.save_items', 'Save items'), style: _font(15, weight: FontWeight.w600, color: white)),
            ),
          ),
        ]),
      ),
    );
  }

  void _clearTypedItems() {
    photoController.typedItemsController.clear();
    photoController.typedItems.value = '';
  }

  Future<void> _changeAddress() async {
    await Navigator.push(
      context,
      MaterialPageRoute(builder: (context) => const ManageAddress(isFromCartScreen: true)),
    );
    if (addressController.address.isNotEmpty) {
      final selectedId = addressController.selectedAdressId.value;
      setState(() {
        selectedAddress = addressController.address.firstWhereOrNull(
              (a) => a.addressId == selectedId,
            ) ??
            addressController.address.first;
      });
    }
  }

  Future<void> _submit() async {
    final res = await photoController.submitRequest(
      context: context,
      deliveryAddressID: selectedAddress?.addressId,
      deliveryAddressSnapshot: selectedAddress != null
          ? {
              'Address': selectedAddress.address,
              'FlatNo': selectedAddress.flatNo,
              'LandMark': selectedAddress.landmark,
              'Latitude': selectedAddress.latitude,
              'Longitude': selectedAddress.longitude,
            }
          : null,
    );
    if (res != null && res['Status'] == 1) {
      _showSuccessDialog(res['RequestCode'] ?? '');
    }
  }

  void _showSuccessDialog(String requestCode) {
    showDialog(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: Colors.green.withOpacity(0.1), shape: BoxShape.circle),
              child: const Icon(Icons.check_circle, color: Colors.green, size: 54),
            ),
            const SizedBox(height: 16),
            Text(AppText.t('photo.request_submitted', 'Request Submitted!'), style: _font(18, weight: FontWeight.w700)),
            const SizedBox(height: 8),
            Text(AppText.t('photo.reference_code', 'Reference Code: {request_code}', {'request_code': requestCode}), style: _font(14, weight: FontWeight.w600, color: primary)),
            const SizedBox(height: 8),
            Text(
              AppText.t('photo.our_store_team_is_matching_your', 'Our store team is matching your items. You will get a notification when the price proposal is ready for you to confirm.'),
              textAlign: TextAlign.center,
              style: _font(13, color: tColor3),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: primary,
                minimumSize: const Size(double.infinity, 46),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              onPressed: () {
                Navigator.pop(ctx);
                Get.off(() => const PhotoOrdersListScreen());
              },
              child: Text(AppText.t('photo.track_request_status', 'Track Request Status'), style: _font(14, weight: FontWeight.w600, color: white)),
            ),
          ],
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- build

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        elevation: 0,
        backgroundColor: white,
        surfaceTintColor: white,
        centerTitle: true,
        title: Text(AppText.t('photo.order_by_photo', 'Order by Photo'), style: _font(18, weight: FontWeight.w700)),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded, color: tColor),
          onPressed: () => Navigator.pop(context),
        ),
        actions: [
          TextButton.icon(
            onPressed: () => Get.to(() => const PhotoOrdersListScreen()),
            icon: const Icon(Icons.history_rounded, color: primary, size: 18),
            label: Text(AppText.t('photo.my_lists', 'My lists'), style: _font(13, weight: FontWeight.w600, color: primaryDark)),
          ),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _howItWorks(),
              const SizedBox(height: 22),
              _sectionTitle('Your shopping list', 'Add a photo, type it, or both'),
              const SizedBox(height: 10),
              _sourceCards(),
              _picked(),
              const SizedBox(height: 8),
              Row(children: [
                const Icon(Icons.lightbulb_outline_rounded, size: 15, color: Color(0xFFB45309)),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(AppText.t('photo.tip_write_clearly_and_add_the_brand', 'Tip: write clearly and add the brand and size if it matters to you.'),
                      style: _font(11.5, color: const Color(0xFF92400E))),
                ),
              ]),
              const SizedBox(height: 22),
              _sectionTitle('Notes for the store', 'Optional'),
              const SizedBox(height: 10),
              _instructions(),
              const SizedBox(height: 14),
              _sectionTitle('Deliver to', null),
              const SizedBox(height: 10),
              _address(),
            ],
          ),
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Container(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
          decoration: const BoxDecoration(
            color: white,
            border: Border(top: BorderSide(color: cardBorder)),
          ),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            _submitButton(),
            const SizedBox(height: 6),
            Text(AppText.t('photo.nothing_is_charged_now_you_confirm', 'Nothing is charged now. You confirm the price first.'),
                textAlign: TextAlign.center, style: _font(11.5, color: grey70)),
          ]),
        ),
      ),
    );
  }

  /// The whole flow at a glance, so the customer knows what happens after sending.
  Widget _howItWorks() => Container(
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFFF0FDF4), Color(0xFFDCFCE7)]),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFBBF7D0)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(AppText.t('photo.send_your_list_we_do_the_shopping', 'Send your list, we do the shopping'), style: _font(16, weight: FontWeight.w800, color: _darkGreen, height: 1.25)),
          const SizedBox(height: 2),
          Text(AppText.t('photo.how_it_works', 'How it works'), style: _font(12, color: tColor4)),
          const SizedBox(height: 12),
          _flowStep(Icons.photo_camera_rounded, '1. Send your list', 'Photo of a handwritten list, or type it.'),
          _flowStep(Icons.manage_search_rounded, '2. We find your items',
              'The store matches each item and prices it. We may call you if something is unclear.'),
          _flowStep(Icons.fact_check_rounded, '3. You check and confirm',
              'You get a notification with the price. Confirm it, or reject it at no cost.'),
          _flowStep(Icons.delivery_dining_rounded, '4. We deliver', 'Pay on delivery or online, as with any order.', last: true),
        ]),
      );

  Widget _flowStep(IconData icon, String title, String text, {bool last = false}) => IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SizedBox(
            width: 34,
            child: Column(children: [
              Container(
                width: 30,
                height: 30,
                decoration: const BoxDecoration(color: primary, shape: BoxShape.circle),
                child: Icon(icon, color: white, size: 16),
              ),
              if (!last)
                Expanded(child: Container(width: 2, margin: const EdgeInsets.symmetric(vertical: 2), color: const Color(0xFF86EFAC))),
            ]),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(top: 4, bottom: last ? 0 : 12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: _font(13.5, weight: FontWeight.w700)),
                Text(text, style: _font(11.5, color: tColor4, height: 1.35)),
              ]),
            ),
          ),
        ]),
      );

  Widget _sectionTitle(String title, String? hint) => Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Text(title, style: _font(15.5, weight: FontWeight.w700)),
        if (hint != null) ...[
          const SizedBox(width: 8),
          Flexible(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 2),
              child: Text(hint, maxLines: 1, overflow: TextOverflow.ellipsis, style: _font(11.5, color: grey70)),
            ),
          ),
        ],
      ]);

  /// Two clear choices: a photo (camera or gallery) or a typed list.
  Widget _sourceCards() => Row(children: [
        Expanded(
          child: _sourceCard(icon: Icons.photo_camera_rounded, title: AppText.t('photo.add_a_photo', 'Add a photo'), text: AppText.t('photo.camera_or_gallery', 'Camera or gallery'), onTap: _choosePhoto),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: _sourceCard(icon: Icons.edit_note_rounded, title: AppText.t('photo.type_the_list', 'Type the list'), text: AppText.t('photo.one_item_per_line', 'One item per line'), onTap: _typeItems),
        ),
      ]);

  Widget _sourceCard({required IconData icon, required String title, required String text, required VoidCallback onTap}) => Material(
        color: white,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(14), border: Border.all(color: cardBorder)),
            child: Row(children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: primaryGhost, borderRadius: BorderRadius.circular(10)),
                child: Icon(icon, color: primary, size: 22),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: _font(13.5, weight: FontWeight.w700)),
                  Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: _font(11, color: grey70)),
                ]),
              ),
            ]),
          ),
        ),
      );

  void _choosePhoto() {
    showModalBottomSheet(
      context: context,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const SizedBox(height: 8),
          ListTile(
            leading: const Icon(Icons.photo_camera_rounded, color: primary),
            title: Text(AppText.t('photo.take_a_photo', 'Take a photo'), style: _font(14.5, weight: FontWeight.w600)),
            onTap: () {
              Navigator.pop(ctx);
              photoController.pickImage(ImageSource.camera);
            },
          ),
          ListTile(
            leading: const Icon(Icons.photo_library_rounded, color: primary),
            title: Text(AppText.t('photo.choose_from_gallery', 'Choose from gallery'), style: _font(14.5, weight: FontWeight.w600)),
            onTap: () {
              Navigator.pop(ctx);
              photoController.pickImage(ImageSource.gallery);
            },
          ),
          const SizedBox(height: 8),
        ]),
      ),
    );
  }

  /// What the customer has added so far: the photo and/or the typed list.
  Widget _picked() => Obx(() {
        final img = photoController.pickedImage.value;
        final typed = photoController.typedItems.value;
        if (img == null && typed.isEmpty) return const SizedBox.shrink();
        return Column(children: [
          if (img != null)
            Container(
              margin: const EdgeInsets.only(top: 12),
              decoration: BoxDecoration(
                color: white,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: cardBorder),
              ),
              child: Row(children: [
                ClipRRect(
                  borderRadius: const BorderRadius.horizontal(left: Radius.circular(12)),
                  child: Image.file(File(img.path), width: 84, height: 84, fit: BoxFit.cover),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Icon(Icons.check_circle_rounded, color: primary, size: 16),
                      const SizedBox(width: 4),
                      Text(AppText.t('photo.photo_added', 'Photo added'), style: _font(13, weight: FontWeight.w600)),
                    ]),
                    Row(children: [
                      TextButton(
                        onPressed: _choosePhoto,
                        child: Text(AppText.t('photo.replace', 'Replace'), style: _font(12.5, weight: FontWeight.w600, color: primary)),
                      ),
                      TextButton(
                        onPressed: photoController.clearImage,
                        child: Text(AppText.t('photo.remove', 'Remove'), style: _font(12.5, weight: FontWeight.w600, color: red)),
                      ),
                    ]),
                  ]),
                ),
              ]),
            ),
          if (typed.isNotEmpty)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(top: 12),
              padding: const EdgeInsets.fromLTRB(12, 10, 4, 4),
              decoration: BoxDecoration(
                color: _orangeBg,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: _orange.withOpacity(0.35)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  const Icon(Icons.check_circle_rounded, color: primary, size: 16),
                  const SizedBox(width: 4),
                  Text(AppText.t('photo.your_typed_list', 'Your typed list'), style: _font(13, weight: FontWeight.w600)),
                ]),
                const SizedBox(height: 4),
                Text(typed, maxLines: 6, overflow: TextOverflow.ellipsis, style: _font(12.5, color: tColor4, height: 1.4)),
                Row(children: [
                  TextButton(
                    onPressed: _typeItems,
                    child: Text(AppText.t('photo.edit', 'Edit'), style: _font(12.5, weight: FontWeight.w600, color: _orange)),
                  ),
                  TextButton(
                    onPressed: _clearTypedItems,
                    child: Text(AppText.t('photo.remove', 'Remove'), style: _font(12.5, weight: FontWeight.w600, color: red)),
                  ),
                ]),
              ]),
            ),
        ]);
      });

  InputDecoration _inputDecoration(String hint) => InputDecoration(
        filled: true,
        fillColor: white,
        hintText: hint,
        hintStyle: _font(12.5, color: Colors.grey),
        contentPadding: const EdgeInsets.all(12),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: cardBorder)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: cardBorder)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: primary, width: 1.5)),
      );

  Widget _instructions() => TextField(
        controller: photoController.notesController,
        maxLines: 3,
        minLines: 2,
        maxLength: 500,
        style: _font(13.5),
        decoration: _inputDecoration('e.g. Amul only, small packs, call before replacing an item').copyWith(
          prefixIcon: const Padding(
            padding: EdgeInsets.only(bottom: 36),
            child: Icon(Icons.edit_rounded, color: grey70, size: 18),
          ),
        ),
      );

  Widget _address() => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: white,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: cardBorder),
        ),
        child: Row(children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: primary.withOpacity(0.12), shape: BoxShape.circle),
            child: const Icon(Icons.location_on_rounded, color: primary, size: 26),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(
                selectedAddress != null
                    ? '${selectedAddress.flatNo ?? ''} ${selectedAddress.landmark ?? ''}'.trim()
                    : 'No address selected',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: _font(13.5, weight: FontWeight.w700),
              ),
              Text(
                selectedAddress != null ? (selectedAddress.address ?? '') : 'Tap Select to pick a delivery address',
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: _font(11.5, color: grey70),
              ),
            ]),
          ),
          const SizedBox(width: 8),
          OutlinedButton(
            style: OutlinedButton.styleFrom(
              backgroundColor: primaryGhost,
              side: const BorderSide(color: primary),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            ),
            onPressed: _changeAddress,
            child: Text(selectedAddress != null ? 'Change' : 'Select', style: _font(13, weight: FontWeight.w600, color: primaryDark)),
          ),
        ]),
      );

  Widget _submitButton() => Obx(() {
        final loading = photoController.isUploading.value;
        return SizedBox(
          width: double.infinity,
          height: 54,
          child: ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: primary,
              disabledBackgroundColor: primary.withOpacity(0.6),
              elevation: 2,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            onPressed: loading ? null : _submit,
            child: loading
                ? Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: white, strokeWidth: 2)),
                    const SizedBox(width: 12),
                    Text(AppText.t('photo.sending', 'Sending...'), style: _font(15, weight: FontWeight.w600, color: white)),
                  ])
                : Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text(AppText.t('photo.send_list_for_pricing', 'Send list for pricing'), style: _font(16, weight: FontWeight.w700, color: white)),
                    const SizedBox(width: 8),
                    const Icon(Icons.arrow_forward_rounded, color: white),
                  ]),
          ),
        );
      });
}
