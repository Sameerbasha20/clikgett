import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/skeletons.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/network_image.dart';
import 'package:fav_app/new/NewScreens/Homepage/SearchScreen.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/home_sections/clikgett_product_card.dart';
import 'package:fav_app/new/NewScreens/Widgets/floating_cart_bar.dart';
import 'package:fav_app/new/Services/storefront_services.dart';
import 'package:fav_app/old/Models/Home/home_model.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Category browser: subcategories on a left rail, products of the selected
/// subcategory in a 2-column grid on the right (Blinkit layout).
class SingleCategory extends StatefulWidget {
  const SingleCategory(
      {super.key,
      required this.categories,
      this.isFromHomeScreen = false,
      this.subCategory = false,
      this.backtoCategories = false,
      this.initialSubCategoryId});

  final SpecialCategory categories;
  final bool? isFromHomeScreen;
  final bool? subCategory;
  final bool? backtoCategories;

  /// Opens with this subcategory selected (e.g. from a banner).
  final int? initialSubCategoryId;

  @override
  State<SingleCategory> createState() => _SingleCategoryState();
}

class _SingleCategoryState extends State<SingleCategory> {
  static const _sortOptions = {
    '': 'Relevance',
    'price_asc': 'Price: low to high',
    'price_desc': 'Price: high to low',
    'discount': 'Biggest discount',
  };

  final ScrollController _scroll = ScrollController();
  List<SubCategoryItem> _subcategories = [];
  SubCategoryItem? _selected; // null = all products in the category
  final List<BestItem> _products = [];
  int _nextOffset = 0;
  bool _loadingSubs = true;
  bool _loadingPage = false;
  bool _error = false;
  String _sort = '';

  int get _categoryId => widget.categories.categoryId ?? 0;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      if (_scroll.position.pixels > _scroll.position.maxScrollExtent - 400) _loadMore();
    });
    _loadSubcategories();
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _loadSubcategories() async {
    try {
      final subs = await StorefrontServices.subcategories(_categoryId);
      if (!mounted) return;
      setState(() {
        _subcategories = subs;
        _loadingSubs = false;
        for (final sub in subs) {
          if (sub.id == widget.initialSubCategoryId) _selected = sub;
        }
      });
    } catch (_) {
      if (mounted) setState(() => _loadingSubs = false);
    }
    _reload();
  }

  void _reload() {
    _products.clear();
    _nextOffset = 0;
    _error = false;
    if (_scroll.hasClients) _scroll.jumpTo(0);
    _loadMore();
  }

  Future<void> _loadMore() async {
    if (_loadingPage || _nextOffset < 0) return;
    setState(() => _loadingPage = true);
    try {
      final page = await StorefrontServices.categoryProducts(
        categoryId: _categoryId,
        subCategoryId: _selected?.id,
        offset: _nextOffset,
        sort: _sort,
      );
      if (!mounted) return;
      setState(() {
        _products.addAll(page.products);
        _nextOffset = page.nextOffset;
        _loadingPage = false;
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          _error = true;
          _loadingPage = false;
        });
      }
    }
  }

  static const _sortIcons = {
    '': Icons.auto_awesome_rounded,
    'price_asc': Icons.trending_up_rounded,
    'price_desc': Icons.trending_down_rounded,
    'discount': Icons.local_offer_rounded,
  };

  /// Sort options as a bottom sheet (one tap picks and closes).
  void _openSort() {
    showModalBottomSheet(
      context: context,
      backgroundColor: white,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Center(
              child: Container(width: 40, height: 4, decoration: BoxDecoration(color: cardBorder, borderRadius: BorderRadius.circular(2))),
            ),
            const SizedBox(height: 14),
            Text(AppText.t('home.sort_by', 'Sort by'), style: GoogleFonts.poppins(fontSize: 17, fontWeight: FontWeight.w700, color: tColor)),
            const SizedBox(height: 8),
            for (final e in _sortOptions.entries)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Material(
                  color: e.key == _sort ? primaryLight : white,
                  borderRadius: BorderRadius.circular(14),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () {
                      Navigator.pop(ctx);
                      if (e.key == _sort) return;
                      setState(() => _sort = e.key);
                      _reload();
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: e.key == _sort ? primary : cardBorder),
                      ),
                      child: Row(children: [
                        Container(
                          width: 36,
                          height: 36,
                          decoration: BoxDecoration(
                            color: e.key == _sort ? white : const Color(0xFFF1F5F9),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Icon(_sortIcons[e.key], size: 19, color: e.key == _sort ? primaryDark : tColor3),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(e.value,
                              style: GoogleFonts.poppins(
                                  fontSize: 14,
                                  fontWeight: e.key == _sort ? FontWeight.w700 : FontWeight.w500,
                                  color: e.key == _sort ? primaryDark : tColor)),
                        ),
                        if (e.key == _sort) const Icon(Icons.check_circle_rounded, color: primary, size: 22),
                      ]),
                    ),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
  }

  void _select(SubCategoryItem? sub) {
    if (sub?.id == _selected?.id) return;
    setState(() => _selected = sub);
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    final title = (widget.categories.categoryName ?? '').trim();
    return Scaffold(
      backgroundColor: white,
      appBar: AppBar(
        backgroundColor: white,
        foregroundColor: tColor,
        elevation: 0.5,
        titleSpacing: 0,
        title: Text(title, style: GoogleFonts.poppins(fontSize: 16, fontWeight: FontWeight.w700)),
        actions: [
          IconButton(
            icon: const Icon(Icons.search_rounded),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SearchScreen())),
          ),
          Padding(
            padding: const EdgeInsets.only(right: 10),
            child: TextButton.icon(
              onPressed: _openSort,
              style: TextButton.styleFrom(
                foregroundColor: _sort.isEmpty ? tColor : primaryDark,
                backgroundColor: _sort.isEmpty ? const Color(0xFFF1F5F9) : primaryLight,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                shape: const StadiumBorder(),
              ),
              icon: const Icon(Icons.swap_vert_rounded, size: 18),
              label: Row(mainAxisSize: MainAxisSize.min, children: [
                Text(AppText.t('home.sort', 'Sort'), style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w600)),
                if (_sort.isNotEmpty) ...[
                  const SizedBox(width: 5),
                  Container(width: 7, height: 7, decoration: const BoxDecoration(color: primary, shape: BoxShape.circle)),
                ],
              ]),
            ),
          ),
        ],
      ),
      body: Stack(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _rail(),
              Expanded(child: _grid()),
            ],
          ),
          const Positioned(left: 0, right: 0, bottom: 12, child: FloatingCartBar()),
        ],
      ),
    );
  }

  static const _railTints = [
    Color(0xFFE8F5E9), Color(0xFFFFF3E0), Color(0xFFE3F2FD), Color(0xFFFCE4EC),
    Color(0xFFF3E5F5), Color(0xFFFFFDE7), Color(0xFFE0F7FA), Color(0xFFEFEBE9),
  ];

  /// An icon that fits the subcategory name, for subcategories without a picture.
  static IconData _railIcon(String name) {
    final n = name.toLowerCase();
    const map = <String, IconData>{
      'oil': Icons.water_drop_outlined,
      'ghee': Icons.water_drop_outlined,
      'shampoo': Icons.soap_outlined,
      'soap': Icons.soap_outlined,
      'wash': Icons.local_laundry_service_outlined,
      'detergent': Icons.local_laundry_service_outlined,
      'clean': Icons.cleaning_services_outlined,
      'colour': Icons.palette_outlined,
      'color': Icons.palette_outlined,
      'hair': Icons.face_retouching_natural_outlined,
      'tea': Icons.emoji_food_beverage_outlined,
      'coffee': Icons.coffee_outlined,
      'juice': Icons.local_drink_outlined,
      'drink': Icons.local_drink_outlined,
      'milk': Icons.local_drink_outlined,
      'biscuit': Icons.cookie_outlined,
      'cookie': Icons.cookie_outlined,
      'chocolate': Icons.cookie_outlined,
      'rice': Icons.rice_bowl_outlined,
      'atta': Icons.bakery_dining_outlined,
      'flour': Icons.bakery_dining_outlined,
      'bread': Icons.bakery_dining_outlined,
      'masala': Icons.local_fire_department_outlined,
      'spice': Icons.local_fire_department_outlined,
      'fruit': Icons.apple,
      'vegetable': Icons.eco_outlined,
      'dal': Icons.grain_outlined,
      'pulse': Icons.grain_outlined,
      'snack': Icons.fastfood_outlined,
      'namkeen': Icons.fastfood_outlined,
      'noodle': Icons.ramen_dining_outlined,
      'sugar': Icons.icecream_outlined,
      'salt': Icons.grain_outlined,
      'dry': Icons.spa_outlined,
      'nut': Icons.spa_outlined,
      'baby': Icons.child_care_outlined,
      'tooth': Icons.clean_hands_outlined,
      'skin': Icons.face_outlined,
      'cream': Icons.face_outlined,
    };
    for (final e in map.entries) {
      if (n.contains(e.key)) return e.value;
    }
    return Icons.shopping_basket_outlined;
  }

  /// Subcategory rail: tinted tiles, the selected one lifted onto white with a green bar.
  Widget _rail() {
    if (_loadingSubs) {
      return SizedBox(width: 74, child: Skeleton.sideRail());
    }
    final items = <SubCategoryItem?>[null, ..._subcategories];
    final categoryImage = widget.categories.imageUrl;
    return Container(
      width: 74,
      color: bg1,
      child: ListView.builder(
        padding: const EdgeInsets.only(top: 6, bottom: 100),
        itemCount: items.length,
        itemBuilder: (_, i) {
          final sub = items[i];
          final selected = sub?.id == _selected?.id;
          final label = sub?.name ?? 'All';
          final image = sub == null ? categoryImage : sub.imageUrl;
          final tint = _railTints[i % _railTints.length];
          return GestureDetector(
            onTap: () => _select(sub),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 220),
              curve: Curves.easeOut,
              margin: const EdgeInsets.only(bottom: 2, right: 5),
              padding: const EdgeInsets.fromLTRB(6, 8, 4, 8),
              decoration: BoxDecoration(
                color: selected ? white : Colors.transparent,
                borderRadius: const BorderRadius.horizontal(right: Radius.circular(16)),
                boxShadow: selected ? softCardShadow : null,
              ),
              child: Stack(clipBehavior: Clip.none, children: [
                // Full width, so tiles with short labels ("All", "Ghee") stay centred like the rest.
                SizedBox(
                  width: double.infinity,
                  child: Column(children: [
                  AnimatedScale(
                    scale: selected ? 1.06 : 1,
                    duration: const Duration(milliseconds: 220),
                    child: Container(
                      width: 42,
                      height: 42,
                      clipBehavior: Clip.antiAlias,
                      decoration: BoxDecoration(
                        color: selected ? primaryGhost : tint,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: selected ? primary : Colors.transparent, width: 1.5),
                      ),
                      child: image != null && image.isNotEmpty
                          ? Padding(padding: const EdgeInsets.all(3), child: CustomNetworkImage(url: image, fit: BoxFit.contain))
                          : Icon(sub == null ? Icons.grid_view_rounded : _railIcon(label),
                              color: selected ? primaryDark : tColor4, size: 20),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(label,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: GoogleFonts.poppins(
                          fontSize: 10,
                          height: 1.2,
                          fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                          color: selected ? primaryDark : tColor3)),
                  ]),
                ),
                Positioned(
                  left: -6,
                  top: 6,
                  bottom: 6,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 220),
                    width: 4,
                    decoration: BoxDecoration(
                      color: selected ? primary : Colors.transparent,
                      borderRadius: const BorderRadius.horizontal(right: Radius.circular(4)),
                    ),
                  ),
                ),
              ]),
            ),
          );
        },
      ),
    );
  }

  Widget _grid() {
    if (_products.isEmpty && (_loadingPage || _loadingSubs)) {
      return const Skeleton(kind: SkeletonKind.productGrid, padding: EdgeInsets.all(8));
    }
    if (_products.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(_error ? Icons.wifi_off_rounded : Icons.inventory_2_outlined, size: 44, color: grey70),
              const SizedBox(height: 10),
              Text(_error ? 'Could not load products' : 'No products here yet',
                  textAlign: TextAlign.center, style: GoogleFonts.poppins(fontSize: 13.5, color: tColor3)),
              if (_error) TextButton(onPressed: _reload, child: Text(AppText.t('home.retry', 'Retry'))),
            ],
          ),
        ),
      );
    }
    final rows = ProductPairRow.rows(_products.length);
    Widget card(int i) => ClikgettProductCard(key: ValueKey('cat-${_products[i].productId}'), product: _products[i], width: null);
    return ListView.builder(
      controller: _scroll,
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 110),
      itemCount: rows + (_nextOffset >= 0 ? 1 : 0),
      itemBuilder: (_, r) {
        if (r >= rows) {
          // Loading the next page.
          return SizedBox(
            height: ClikgettProductCard.heightFor(context),
            child: ProductPairRow(left: Skeleton.tile(), right: Skeleton.tile()),
          );
        }
        final i = r * 2;
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: ProductPairRow(left: card(i), right: i + 1 < _products.length ? card(i + 1) : null),
        );
      },
    );
  }
}
