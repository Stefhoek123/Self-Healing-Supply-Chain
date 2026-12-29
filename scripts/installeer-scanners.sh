#!/usr/bin/env bash
# Installeert Syft en Grype op een vaste versie en controleert de SHA-256.
# Zo kan een gekaapte release van een scanner niet ongemerkt de pipeline in.
set -euo pipefail

SYFT_VERSIE=1.58.0
SYFT_SHA256=8bf6b1b9f1cd0b9eaca595f8f4b45f5d2815850a5b0f78d31fac0023772d24e8
GRYPE_VERSIE=0.124.0
GRYPE_SHA256=eac3d7bfde660dcf286c32da3e470e1dd957fe5fe31bf4b32967587b35fb28fe

doel="${1:?geef de doelmap op}"
mkdir -p "$doel"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

installeer() {
  local naam="$1" versie="$2" sha="$3"
  local bestand="${naam}_${versie}_linux_amd64.tar.gz"
  curl -sSfL --retry 3 -o "$tmp/$bestand" "https://github.com/anchore/$naam/releases/download/v$versie/$bestand"
  echo "$sha  $tmp/$bestand" | sha256sum --check --quiet
  tar -xzf "$tmp/$bestand" -C "$doel" "$naam"
  echo "$naam $versie geinstalleerd, checksum klopt"
}

installeer syft "$SYFT_VERSIE" "$SYFT_SHA256"
installeer grype "$GRYPE_VERSIE" "$GRYPE_SHA256"
