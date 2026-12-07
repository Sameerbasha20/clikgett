import 'package:fav_app/new/Services/common/app_text.dart';
import 'package:fav_app/new/NewScreens/Account/Widgets/deleteAccount.dart';
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
// import 'package:uptik/Utils/colors.dart';
// import 'package:uptik/provider/deleteAccountProvider.dart';

class DeleteAccountDialog extends StatefulWidget {
  String toke;
  DeleteAccountDialog({super.key, required this.toke});

  @override
  State<DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<DeleteAccountDialog> {
  @override
  Widget build(BuildContext context) {
    final isDarkMode = Theme.of(context).brightness == Brightness.dark;

    return Dialog(
      insetPadding: const EdgeInsets.symmetric(horizontal: 10),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      backgroundColor: isDarkMode ? Colors.black : Colors.white,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Top icon
            CircleAvatar(
              radius: 30,
              backgroundColor: Colors.redAccent.withOpacity(0.15),
              child: const Icon(
                Icons.warning_amber_rounded,
                size: 40,
                color: Colors.redAccent,
              ),
            ),
            const SizedBox(height: 20),

            // Title
            Text(
              AppText.t('profile.delete_account_2', 'Delete Account?'),
              style: GoogleFonts.montserrat(
                fontWeight: FontWeight.w700,
                fontSize: 18,
                color: Colors.redAccent,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 10),

            // Message
            Text(
              AppText.t('profile.are_you_sure_you_want_to_permanently', 'Are you sure you want to permanently delete your account? This action cannot be undone.'),
              style: GoogleFonts.montserrat(
                fontWeight: FontWeight.w400,
                fontSize: 15,
                color: isDarkMode ? Colors.grey[400] : Colors.black87,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 25),

            // Buttons
            Row(
              children: [
                Expanded(
                  child: TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    style: TextButton.styleFrom(
                      foregroundColor: isDarkMode ? Colors.white : Colors.black,
                      textStyle: GoogleFonts.montserrat(
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    child: Text(AppText.t('profile.cancel', 'Cancel')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () {
                      // Navigator.of(context).pop();
                      deleteUserAndLogout(context, widget.toke);
                      // context.read<DeleteAccountProvider>().deleteAccount(); // Replace with actual method
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.redAccent,
                      foregroundColor: Colors.white,
                      textStyle: GoogleFonts.montserrat(
                        fontWeight: FontWeight.w600,
                      ),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    child: Text(AppText.t('profile.delete', 'Delete')),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
