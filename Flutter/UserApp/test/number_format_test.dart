import 'package:fav_app/new/Constants/number_format.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('pack sizes drop trailing zeros but keep real decimals', () {
    expect(cleanNumber('50.000'), '50');
    expect(cleanNumber('0.500'), '0.5');
    expect(cleanNumber(0.125), '0.125');
    expect(cleanNumber(1.25), '1.25');
    expect(packSize('0.750', 'kg'), '0.75 kg');
  });

  test('unit text from the server is tidied', () {
    expect(tidyUnit('1.000 Ltr'), '1 Ltr');
    expect(tidyUnit('0.500 kg'), '0.5 kg');
    expect(tidyUnit('10.05 kg'), '10.05 kg');
    expect(tidyUnit('500 gms'), '500 gms');
    expect(tidyUnit('2 x 0.250 kg'), '2 x 0.25 kg');
    expect(tidyUnit(null), '');
  });

  test('bills keep paise', () {
    expect(money(4.8), '₹4.80');
    expect(money(44), '₹44');
  });
}
