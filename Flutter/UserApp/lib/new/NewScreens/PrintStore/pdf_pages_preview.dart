import 'package:fav_app/new/Services/common/app_text.dart';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:fav_app/new/Constants/colors.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:pdfx/pdfx.dart';

/// The pages of an uploaded PDF inside the print preview: page 1 first, arrows to step
/// through the rest, greyed when the file prints in black & white.
class PdfPagesPreview extends StatefulWidget {
  final String url;
  final String fileName;
  final bool color;

  const PdfPagesPreview({super.key, required this.url, required this.fileName, required this.color});

  @override
  State<PdfPagesPreview> createState() => _PdfPagesPreviewState();
}

class _PdfPagesPreviewState extends State<PdfPagesPreview> {
  // Downloaded documents and rendered pages, kept while the app runs so swiping between
  // files or changing settings does not download or render again.
  static final Map<String, Future<PdfDocument>> _docs = {};
  static final Map<String, Uint8List> _rendered = {};

  PdfDocument? _doc;
  int _page = 1;
  Uint8List? _image;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    _open();
  }

  Future<void> _open() async {
    try {
      final doc = await _docs.putIfAbsent(widget.url, () async {
        final res = await Dio().get<List<int>>(widget.url, options: Options(responseType: ResponseType.bytes));
        final data = Uint8List.fromList(res.data ?? const []);
        if (data.length < 4 || String.fromCharCodes(data.sublist(0, 4)) != '%PDF') throw Exception('Not a PDF');
        return PdfDocument.openData(data);
      });
      if (!mounted) return;
      _doc = doc;
      await _show(1);
    } catch (_) {
      _docs.remove(widget.url);
      if (mounted) setState(() => _failed = true);
    }
  }

  Future<void> _show(int page) async {
    final doc = _doc;
    if (doc == null || page < 1 || page > doc.pagesCount) return;
    setState(() => _page = page);
    final key = '${widget.url}#$page';
    var bytes = _rendered[key];
    if (bytes == null) {
      final p = await doc.getPage(page);
      // About 2x the preview's size: sharp, but quick to render.
      final img = await p.render(width: p.width * 1.2, height: p.height * 1.2, format: PdfPageImageFormat.jpeg, backgroundColor: '#FFFFFF');
      await p.close();
      bytes = img?.bytes;
      if (bytes != null) _rendered[key] = bytes;
    }
    if (mounted && _page == page) setState(() => _image = bytes);
  }

  @override
  Widget build(BuildContext context) {
    if (_failed) {
      return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        const Icon(Icons.picture_as_pdf_rounded, size: 56, color: Color(0xFFDC2626)),
        const SizedBox(height: 8),
        Text(widget.fileName,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            textAlign: TextAlign.center,
            style: GoogleFonts.poppins(fontSize: 12.5, fontWeight: FontWeight.w600, color: tColor)),
        Text(AppText.t('print.preview_not_available', 'Preview not available'), style: GoogleFonts.poppins(fontSize: 11.5, color: tColor3)),
      ]);
    }
    final total = _doc?.pagesCount ?? 0;
    return Stack(children: [
      Positioned.fill(
        child: _image == null
            ? const Center(child: SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.5, color: primary)))
            : ColorFiltered(
                colorFilter: widget.color
                    ? const ColorFilter.mode(Colors.transparent, BlendMode.dst)
                    : const ColorFilter.matrix([
                        0.2126, 0.7152, 0.0722, 0, 0,
                        0.2126, 0.7152, 0.0722, 0, 0,
                        0.2126, 0.7152, 0.0722, 0, 0,
                        0, 0, 0, 1, 0,
                      ]),
                child: Image.memory(_image!, fit: BoxFit.contain, gaplessPlayback: true),
              ),
      ),
      if (total > 0)
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Center(
            child: Container(
              decoration: BoxDecoration(color: Colors.black.withOpacity(0.65), borderRadius: BorderRadius.circular(20)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                _arrow(Icons.chevron_left_rounded, _page > 1 ? () => _show(_page - 1) : null),
                Text(AppText.t('print.page_of', 'Page {page} of {total}', {'page': _page, 'total': total}), style: GoogleFonts.poppins(fontSize: 11.5, fontWeight: FontWeight.w600, color: Colors.white)),
                _arrow(Icons.chevron_right_rounded, _page < total ? () => _show(_page + 1) : null),
              ]),
            ),
          ),
        ),
    ]);
  }

  Widget _arrow(IconData icon, VoidCallback? onTap) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Padding(
          padding: const EdgeInsets.all(4),
          child: Icon(icon, size: 22, color: onTap == null ? Colors.white38 : Colors.white),
        ),
      );
}
