/// Razorpay Checkout layout shared by every payment (order, ClikGett Cash, membership).
///
/// The first section is "UPI apps on this phone": UPI Intent lists only the UPI apps that are
/// installed (PhonePe, Google Pay, Paytm, CRED, BHIM ...), and the customer picks one; no app
/// is chosen for them. Cards, netbanking and the other methods enabled in the Razorpay
/// Dashboard follow below as usual. Android can only see the installed apps because of the
/// `<queries>` entry for `upi://pay` in AndroidManifest.xml.
const Map<String, dynamic> razorpayCheckoutConfig = {
  'display': {
    'blocks': {
      'upi_apps': {
        'name': 'UPI apps on this phone',
        'instruments': [
          {
            'method': 'upi',
            'flows': ['intent'],
          },
        ],
      },
    },
    'sequence': ['block.upi_apps'],
    'preferences': {'show_default_blocks': true},
  },
};
