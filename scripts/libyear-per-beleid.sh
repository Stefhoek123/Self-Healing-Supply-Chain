#!/usr/bin/env bash
# Past elk beleid toe op de dependencies van de nulmeting (tag "nulmeting") en meet daarna LibYear.
# Gebruik: bash scripts/libyear-per-beleid.sh <uitvoer.csv>
set -euo pipefail
uitvoer="$(realpath -m "${1:?geef het uitvoerbestand op}")"
peildatum='2026-12-29T09:46:02Z'
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echo 'beleid,libyear_direct,libyear_alle' > "$uitvoer"
for beleid in baseline A B B+; do
  werk="$tmp/$beleid"
  mkdir "$werk"
  cp -r src test scripts beveiliging .npmrc "$werk/"
  git show nulmeting:package.json > "$werk/package.json"
  git show nulmeting:package-lock.json > "$werk/package-lock.json"
  (
    cd "$werk"
    npm ci --silent
    if [ "$beleid" != baseline ]; then node scripts/herstel.mjs --beleid "$beleid" --peildatum "$peildatum"; fi
    node scripts/libyear.mjs --label meting --peildatum "$peildatum" > /dev/null
    tail -n 1 metingen/libyear.csv | awk -F, -v b="$beleid" '{print b "," $4 "," $6}' >> "$uitvoer"
  )
done
cat "$uitvoer"
