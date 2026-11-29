import 'package:fav_app/new/Services/common/customer_message.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('customers never see errors', () {
    for (final m in [
      'Error', 'error', 'Not found', 'Something went wrong', 'Database error',
      'Exception: FormatException: Unexpected character', "type 'Null' is not a subtype of type 'String'",
      'NoSuchMethodError: Class has no instance getter message', 'Unauthorized', 'Token empty',
      'OrderID is required', 'Could not load products', '<!doctype html>', '', null,
    ]) {
      test('hides "$m"', () => expect(customerMessage(m), isNull));
    }
  });

  test('connection problems become one calm hint', () {
    for (final m in ['Network error', 'SocketException: Failed host lookup', 'Could not reach the store. Please check your internet and try again.']) {
      expect(customerMessage(m), offlineHint);
    }
  });

  test('calm replacements', () {
    expect(customerMessage('Re-Login Please'), loginAgainHint);
    expect(customerMessage('Token expired'), loginAgainHint);
    expect(customerMessage('PromoCode not found'), couponHint);
  });

  test('guidance is shown unchanged', () {
    for (final m in ['Please select an address', 'Invalid OTP', 'Quantity not available', 'Only 3 available',
        'Could not cancel. Please try again.', 'Invalid Promo Code', 'Payment was not completed. No money was taken for this order.']) {
      expect(customerMessage(m), m);
    }
  });
}
