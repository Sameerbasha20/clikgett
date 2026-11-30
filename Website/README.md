# ClikGett public website (www.clikgett.com, clikgett.com)

This folder is the **built** website that the server serves from `/var/www/site` (nginx,
`deploy/aws/nginx-clikgett.conf`). The original React source code is not in this repository;
this is the live build, taken from the server on 30 Nov 2026 and kept here so it is versioned.

Only the files the site uses are here (the ones in `asset-manifest.json`, plus the icons).
The server also held old builds and source maps (52 MB) that nothing loaded.

## Changes made here (30 Nov 2026)
- `index.html`: removed 4 library tags whose files no longer exist (old Bootstrap 5.0.0 CSS and
  JS on maxcdn, feather-icons CSS, jquery-countdown JS). The site already loads Bootstrap 5.3.3.
- `static/js/main.2523cf4c.js`: Terms & Conditions and Privacy Policy said "[Clikgett]"
  (template brackets) 8 times; now "ClikGett".

Edit text in the built `static/js/main.*.js` only for small wording fixes like this. For
bigger changes the website needs its source code.

## Publish
From the office network (the server only accepts SSH from office addresses):

    powershell -ExecutionPolicy Bypass -File C:\Users\DELL\Desktop\clikgett\deploy\aws-fixes\deploy-website.ps1

It uploads this folder, keeps the current site on the server as `/var/www/site-backup-<date>`,
and switches to the new one in one step. To go back: on the server,
`sudo mv /var/www/site /var/www/site-broken && sudo mv /var/www/site-backup-<date> /var/www/site`.
