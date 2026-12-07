import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/Constants/skeletons.dart';
import 'package:fav_app/new/Constants/number_format.dart';
import 'dart:async';
import 'dart:convert';

import 'package:fav_app/new/Constants/Constants.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:fav_app/new/Constants/network_image.dart';
import 'package:fav_app/new/NewScreens/Homepage/ItemDescription.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/Categories/SingleCategory.dart';
import 'package:fav_app/new/NewScreens/Homepage/Tabs/home_sections/clikgett_product_card.dart';
import 'package:fav_app/new/NewScreens/Support/widgets/search_product_request_card.dart';
import 'package:fav_app/new/NewScreens/Widgets/floating_cart_bar.dart';
import 'package:fav_app/new/Services/common/intercepter.dart';
import 'package:fav_app/old/Models/Home/home_model.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:http/http.dart';
import 'package:http_interceptor/http/intercepted_client.dart';
import 'package:shared_preferences/shared_preferences.dart';

final Client _client = InterceptedClient.build(interceptors: [ApiInterceptor()], requestTimeout: const Duration(seconds: 30));

/// Product search: live suggestions while typing, full results on submit,
/// recent + popular searches and recommendations when the box is empty.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key, this.isFromHomeScreen = false});

  final bool isFromHomeScreen;

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _Suggestion {
  final int productId;
  final String name;
  final String category;
  final String imageUrl;
  final double price;
  final List<String> keywords;

  _Suggestion.fromJson(Map<String, dynamic> j)
      : productId = (j['ProductID'] as num?)?.toInt() ?? 0,
        name = '${j['ProductName'] ?? ''}'.trim(),
        category = '${j['CategoryName'] ?? ''}'.trim(),
        imageUrl = '${j['ImageUrl'] ?? ''}',
        price = (j['OfferPrice'] as num?)?.toDouble() ?? 0,
        keywords = ((j['Keywords'] as List?) ?? const []).map((k) => '$k').take(3).toList();
}

/// A category or subcategory whose name matches the search ("snacks" -> Snacks).
class _CategoryHit {
  final int categoryId;
  final int? subCategoryId;
  final String name;
  final String categoryName;
  final String imageUrl;

  _CategoryHit.fromJson(Map<String, dynamic> j)
      : categoryId = (j['CategoryID'] as num?)?.toInt() ?? 0,
        subCategoryId = (j['SubCategoryID'] as num?)?.toInt(),
        name = '${j['Name'] ?? ''}'.trim(),
        categoryName = '${j['CategoryName'] ?? ''}'.trim(),
        imageUrl = '${j['ImageUrl'] ?? ''}';

  static List<_CategoryHit> listFrom(dynamic v) => (v is List ? v : const [])
      .whereType<Map>()
      .map((e) => _CategoryHit.fromJson(Map<String, dynamic>.from(e)))
      .where((c) => c.categoryId > 0)
      .toList();
}

class _SearchScreenState extends State<SearchScreen> {
  static const _recentKey = 'recent_searches';

  final TextEditingController _query = TextEditingController();
  final FocusNode _focus = FocusNode();
  Timer? _debounce;

  List<String> _recent = [];
  List<String> _popular = [];
  List<BestItem> _recommended = [];
  List<_Suggestion> _suggestions = [];
  List<_CategoryHit> _categoryHits = [];
  List<BestItem>? _results; // null = not searched yet
  String _resultsFor = '';
  bool _searching = false;

  @override
  void initState() {
    super.initState();
    _loadEmptyState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _focus.requestFocus());
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _query.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _loadEmptyState() async {
    final prefs = await SharedPreferences.getInstance();
    _recent = prefs.getStringList(_recentKey) ?? [];
    if (mounted) setState(() {});
    try {
      final popular = await _getJson('/products/suggestions?q=');
      final rec = await _getJson('/products/recommendedproducts');
      if (!mounted) return;
      setState(() {
        _popular = ((popular['PopularSearches'] as List?) ?? []).map((e) => '$e').toList();
        _recommended = ((rec['BestItems'] as List?) ?? [])
            .map((e) => BestItem.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      });
    } catch (_) {
      // Empty state stays minimal if these fail.
    }
  }

  Future<Map<String, dynamic>> _getJson(String path) async {
    final res = await _client.get(Uri.parse('${Constants.baseUrl}$path'));
    final data = jsonDecode(res.body);
    return data is Map<String, dynamic> ? data : {};
  }

  void _onChanged(String text) {
    _debounce?.cancel();
    setState(() {
      if (text.trim() != _resultsFor) _results = null;
    });
    if (text.trim().length < 2) {
      setState(() {
        _suggestions = [];
        _categoryHits = [];
      });
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 300), () async {
      try {
        final data = await _getJson('/products/suggestions?q=${Uri.encodeQueryComponent(text.trim())}');
        if (!mounted || _query.text.trim() != text.trim()) return;
        setState(() {
          _suggestions = ((data['Suggestions'] as List?) ?? [])
              .map((e) => _Suggestion.fromJson(Map<String, dynamic>.from(e)))
              .toList();
          _categoryHits = _CategoryHit.listFrom(data['Categories']);
        });
      } catch (_) {}
    });
  }

  Future<void> _search(String text) async {
    final q = text.trim();
    if (q.isEmpty) return;
    _debounce?.cancel();
    _query.text = q;
    _query.selection = TextSelection.collapsed(offset: q.length);
    _focus.unfocus();
    setState(() {
      _searching = true;
      _suggestions = [];
    });
    _remember(q);
    try {
      final data = await _getJson('/products/search/${Uri.encodeComponent(q)}');
      final list = ((data['Products'] as List?) ?? [])
          .map((e) => BestItem.fromJson(Map<String, dynamic>.from(e)))
          .toList();
      if (!mounted) return;
      setState(() {
        _results = list;
        _categoryHits = _CategoryHit.listFrom(data['Categories']);
        _resultsFor = q;
        _searching = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _results = [];
        _resultsFor = q;
        _searching = false;
      });
    }
  }

  Future<void> _remember(String q) async {
    _recent.removeWhere((r) => r.toLowerCase() == q.toLowerCase());
    _recent.insert(0, q);
    if (_recent.length > 8) _recent = _recent.sublist(0, 8);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setStringList(_recentKey, _recent);
  }

  Future<void> _clearRecent() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_recentKey);
    setState(() => _recent = []);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: white,
      appBar: AppBar(
        backgroundColor: white,
        foregroundColor: tColor,
        elevation: 0.5,
        titleSpacing: 0,
        title: Container(
          height: 42,
          margin: const EdgeInsets.only(right: 12),
          decoration: BoxDecoration(color: bg3, borderRadius: BorderRadius.circular(10)),
          child: TextField(
            controller: _query,
            focusNode: _focus,
            textInputAction: TextInputAction.search,
            onChanged: _onChanged,
            onSubmitted: _search,
            style: GoogleFonts.poppins(fontSize: 14, color: tColor),
            decoration: InputDecoration(
              border: InputBorder.none,
              hintText: AppText.t('search.search_for_products', 'Search for products'),
              hintStyle: GoogleFonts.poppins(fontSize: 14, color: grey70),
              prefixIcon: const Icon(Icons.search_rounded, color: tColor3),
              suffixIcon: _query.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.close_rounded, color: tColor3, size: 20),
                      onPressed: () {
                        _query.clear();
                        _onChanged('');
                        _focus.requestFocus();
                      },
                    ),
              contentPadding: const EdgeInsets.symmetric(vertical: 11),
            ),
          ),
        ),
      ),
      body: Stack(
        children: [
          _body(),
          const Positioned(left: 0, right: 0, bottom: 12, child: FloatingCartBar()),
        ],
      ),
    );
  }

  Widget _body() {
    if (_searching) return const Skeleton(kind: SkeletonKind.productGrid);
    if ((_suggestions.isNotEmpty || _categoryHits.isNotEmpty) && _results == null) return _suggestionList();
    if (_results != null) return _resultsView();
    return _emptyState();
  }

  void _openCategory(_CategoryHit c) {
    _remember(_query.text.trim());
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => SingleCategory(
        categories: SpecialCategory(categoryId: c.categoryId, categoryName: c.categoryName, imageUrl: c.imageUrl),
        initialSubCategoryId: c.subCategoryId,
      ),
    ));
  }

  /// "Shop by category" tiles for matching categories, shown above products.
  Widget _categoryStrip() {
    if (_categoryHits.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(AppText.t('search.categories', 'Categories'), style: GoogleFonts.poppins(fontSize: 12, fontWeight: FontWeight.w700, color: tColor3, letterSpacing: 0.4)),
        const SizedBox(height: 8),
        for (final c in _categoryHits)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Material(
              color: primaryGhost,
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => _openCategory(c),
                child: Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: const Color(0xFFBBF7D0)),
                  ),
                  child: Row(children: [
                    Container(
                      width: 48,
                      height: 48,
                      padding: const EdgeInsets.all(5),
                      decoration: BoxDecoration(color: white, borderRadius: BorderRadius.circular(12)),
                      child: c.imageUrl.isNotEmpty
                          ? CustomNetworkImage(url: c.imageUrl, fit: BoxFit.contain)
                          : const Icon(Icons.category_rounded, color: primaryDark),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(c.name, style: GoogleFonts.poppins(fontSize: 14.5, fontWeight: FontWeight.w700, color: tColor)),
                        Text(c.subCategoryId != null ? 'In ${c.categoryName} · see all' : 'See all products',
                            style: GoogleFonts.poppins(fontSize: 11.5, color: primaryDark, fontWeight: FontWeight.w500)),
                      ]),
                    ),
                    const Icon(Icons.chevron_right_rounded, color: primaryDark),
                  ]),
                ),
              ),
            ),
          ),
      ]),
    );
  }

  Widget _suggestionList() {
    return ListView.separated(
      padding: const EdgeInsets.only(bottom: 100),
      itemCount: _suggestions.length + 2,
      separatorBuilder: (_, i) => i == 0 ? const SizedBox.shrink() : const Divider(height: 1, indent: 68),
      itemBuilder: (_, index) {
        if (index == 0) return _categoryStrip();
        final i = index - 1;
        if (i == _suggestions.length) {
          return ListTile(
            leading: const Icon(Icons.search_rounded, color: primaryDark),
            title: Text(AppText.t('search.see_all_results_for', 'See all results for "{value}"', {'value': _query.text.trim()}),
                style: GoogleFonts.poppins(fontSize: 13.5, fontWeight: FontWeight.w600, color: primaryDark)),
            onTap: () => _search(_query.text),
          );
        }
        final s = _suggestions[i];
        return ListTile(
          leading: Container(
            width: 44,
            height: 44,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(color: bg1, borderRadius: BorderRadius.circular(8)),
            child: CustomNetworkImage(url: s.imageUrl, fit: BoxFit.contain),
          ),
          title: Text(s.name, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: GoogleFonts.poppins(fontSize: 13.5, fontWeight: FontWeight.w500, color: tColor)),
          subtitle: Text(
              s.keywords.isEmpty ? s.category : 'Also: ${s.keywords.join(', ')}',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: GoogleFonts.poppins(fontSize: 11.5, color: grey70)),
          trailing: Text(shelfPrice(s.price),
              style: GoogleFonts.poppins(fontSize: 13, fontWeight: FontWeight.w700, color: tColor)),
          onTap: () {
            _remember(s.name);
            Navigator.of(context).push(MaterialPageRoute(
              builder: (_) => ItemDescription(id: s.productId, title: s.name, percent: 0, throughSearchScreen: true),
            ));
          },
        );
      },
    );
  }

  Widget _resultsView() {
    final results = _results!;
    if (results.isEmpty && _categoryHits.isNotEmpty) {
      return ListView(padding: const EdgeInsets.only(bottom: 100), children: [_categoryStrip()]);
    }
    if (results.isEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(16, 24, 16, 100),
        children: [
          const Icon(Icons.search_off_rounded, size: 52, color: grey70),
          const SizedBox(height: 10),
          Text(AppText.t('search.no_results_for', 'No results for "{results_for}"', {'results_for': _resultsFor}),
              textAlign: TextAlign.center,
              style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w600, color: tColor)),
          const SizedBox(height: 16),
          SearchProductRequestCard(searchQuery: _resultsFor, onClearSearch: () {
            _query.clear();
            setState(() => _results = null);
          }),
        ],
      );
    }
    return CustomScrollView(
      slivers: [
        SliverToBoxAdapter(child: _categoryStrip()),
        SliverToBoxAdapter(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 4),
            child: Text(AppText.t('search.results_for', '{length} results for "{results_for}"', {'length': results.length, 'results_for': _resultsFor}),
                style: GoogleFonts.poppins(fontSize: 13, color: tColor3)),
          ),
        ),
        _productGrid(results, 'res'),
        const SliverToBoxAdapter(child: SizedBox(height: 110)),
      ],
    );
  }

  Widget _emptyState() {
    return CustomScrollView(
      slivers: [
        if (_recent.isNotEmpty) ...[
          SliverToBoxAdapter(child: _heading('Recent searches', action: TextButton(onPressed: _clearRecent, child: Text(AppText.t('search.clear', 'Clear'))))),
          SliverToBoxAdapter(child: _chips(_recent, Icons.history_rounded)),
        ],
        if (_popular.isNotEmpty) ...[
          SliverToBoxAdapter(child: _heading('Popular searches')),
          SliverToBoxAdapter(child: _chips(_popular, Icons.trending_up_rounded)),
        ],
        if (_recommended.isNotEmpty) ...[
          SliverToBoxAdapter(child: _heading('Recommended for you')),
          _productGrid(_recommended, 'rec'),
        ],
        const SliverToBoxAdapter(child: SizedBox(height: 110)),
      ],
    );
  }

  Widget _heading(String text, {Widget? action}) => Padding(
        padding: const EdgeInsets.fromLTRB(14, 16, 6, 6),
        child: Row(
          children: [
            Expanded(child: Text(text, style: GoogleFonts.poppins(fontSize: 15, fontWeight: FontWeight.w700, color: tColor))),
            if (action != null) action,
          ],
        ),
      );

  Widget _chips(List<String> items, IconData icon) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Wrap(
          spacing: 8,
          runSpacing: 8,
          children: items
              .map((q) => ActionChip(
                    avatar: Icon(icon, size: 16, color: tColor3),
                    label: Text(q, style: GoogleFonts.poppins(fontSize: 12.5, color: tColor4)),
                    backgroundColor: white,
                    side: const BorderSide(color: cardBorder),
                    onPressed: () => _search(q),
                  ))
              .toList(),
        ),
      );

  Widget _productGrid(List<BestItem> items, String keyPrefix) => SliverPadding(
        padding: const EdgeInsets.symmetric(horizontal: 10),
        sliver: SliverList(
          delegate: SliverChildBuilderDelegate(
            (_, r) {
              Widget card(int i) => ClikgettProductCard(key: ValueKey('$keyPrefix-${items[i].productId}'), product: items[i], width: null);
              final i = r * 2;
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: ProductPairRow(gap: 10, left: card(i), right: i + 1 < items.length ? card(i + 1) : null),
              );
            },
            childCount: ProductPairRow.rows(items.length),
          ),
        ),
      );
}
