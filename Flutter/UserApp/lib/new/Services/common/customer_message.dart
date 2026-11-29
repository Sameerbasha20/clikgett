// What a customer may see in a pop-up message.
//
// Customers must never see an error: no "Error", no technical or developer text,
// no server failure messages, no "could not load" notices from background
// loading. Those are hidden (returns null). A lost connection becomes one calm
// hint. Guidance about something the customer just did ("Please select an
// address", "Invalid OTP", "Quantity not available", "Could not cancel. Please
// try again.") is shown as it is.

const String offlineHint = 'Please check your internet connection and try again.';
const String loginAgainHint = 'Please log in again to continue.';
const String couponHint = 'This coupon code is not valid';
const String tooManyHint = 'Too many attempts. Please try again later.';

// Connection trouble (shown as one calm hint).
final RegExp _offline = RegExp(
  r'network error|could not reach|socketexception|failed host lookup|connection (refused|reset|closed|failed|timed out)|'
  r'handshakeexception|timeoutexception|timed out|clientexception|no internet|network is unreachable',
  caseSensitive: false,
);

// Messages with a calm replacement.
final RegExp _loginAgain = RegExp(r'^re-?login|token expired|session expired|log ?in again', caseSensitive: false);
final RegExp _coupon = RegExp(r'promo ?code not found|coupon not found', caseSensitive: false);
final RegExp _tooMany = RegExp(r'too many (failed )?(verification )?attempts', caseSensitive: false);

// Technical text, failure wording and developer messages (never shown).
final RegExp _technical = RegExp(
  r'\berror\b|\berrors\b|exception|nosuchmethod|is not a subtype|null check|rangeerror|formatexception|'
  r"type '|\bundefined\b|\bnull\b|cannot read|stack ?trace|status ?code|\bsql\b|er_[a-z_]+|errno|"
  r'<!doctype|<html|internal server|server error|bad request|unauthori[sz]ed|forbidden|access denied|'
  r'\btoken\b|something went wrong|went wrong|failed|failure|not found|oops|invalid json|unexpected|'
  r'\barray\b|\bparameter\b|signature|\bfields?\b|corrupt|upload (folder|url|link)|'
  r'^could not (load|check|refresh|calculate|preview|run)\b|^unable to\b',
  caseSensitive: false,
);
// Internal field names such as OrderID, ProductID, FCMToken, UserMembershipID.
final RegExp _developerName = RegExp(r'\b[A-Z][A-Za-z]*ID\b|\bID\b|\bFCM');

/// Returns the text to show, or null to show nothing.
String? customerMessage(String? raw) {
  final text = (raw ?? '').trim();
  if (text.isEmpty) return null;
  if (_loginAgain.hasMatch(text)) return loginAgainHint;
  if (_offline.hasMatch(text)) return offlineHint;
  if (_coupon.hasMatch(text)) return couponHint;
  if (_tooMany.hasMatch(text)) return tooManyHint;
  if (_technical.hasMatch(text) || _developerName.hasMatch(text)) return null;
  return text;
}
