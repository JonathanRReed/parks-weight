#!/bin/sh
# Copies only the files the site serves into a clean directory and prints its path.
set -eu
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
cp index.html 404.html style.css robots.txt sitemap.xml site.webmanifest _headers favicon.ico favicon.svg apple-touch-icon.png icon-192.png icon-512.png og.png parks.json shapes.json lands.json land-shapes.json us-states.json "$out"/
cp -R js fonts "$out"/
# Keep the original module URLs for browsers with a cached copy of main.js.
if command -v bun >/dev/null 2>&1; then
  bun build style.css --minify --external='fonts/*' --outfile="$out/style.css" >/dev/null
  bun build js/main.js --target=browser --format=esm --minify --outfile="$out/js/main.js" >/dev/null
fi
trap - EXIT
echo "$out"
