# Pictures kept for later (not in the app)

These pictures are not used by the app right now (checked 2026-11-29), so they were moved out of
`Assets/` to keep the APK small. Flutter only packs folders listed in `pubspec.yaml`, and this
folder is not listed.

To use one again: move it back under `Assets/` with the same sub-path
(for example `unused_assets/Images/Homepage/fruits.png` -> `Assets/Images/Homepage/fruits.png`)
and make sure its folder is listed under `flutter: assets:` in `pubspec.yaml`.
