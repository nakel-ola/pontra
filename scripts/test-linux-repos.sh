#!/usr/bin/env bash
# Checks scripts/linux-repos.sh end to end, on a Linux machine with Docker:
# makes small stand-in packages and a throwaway key, builds the repositories,
# lays the flat files out the way pontra.dev's redirects do, and installs
# Pontra with apt on Ubuntu and dnf on Fedora, signatures checked.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'kill "${server:-0}" 2>/dev/null || true; rm -rf "$work"' EXIT
rel="$work/release"
mkdir -p "$rel"

# Stand-in packages, named like the real ones.
mkdir -p "$work/deb/DEBIAN" "$work/deb/usr/bin"
printf '#!/bin/sh\necho pontra-test\n' > "$work/deb/usr/bin/pontra"
chmod 755 "$work/deb/usr/bin/pontra"
printf 'Package: pontra\nVersion: 9.9.9\nArchitecture: amd64\nMaintainer: pontra\nDescription: test\n' > "$work/deb/DEBIAN/control"
dpkg-deb --root-owner-group --build "$work/deb" "$rel/Pontra_9.9.9_amd64.deb" > /dev/null

mkdir -p "$work/rpmbuild/SPECS"
cat > "$work/rpmbuild/SPECS/pontra.spec" <<'EOF'
Name: Pontra
Version: 9.9.9
Release: 1
Summary: test
License: MIT
BuildArch: x86_64
%description
test
%install
mkdir -p %{buildroot}/usr/bin
printf '#!/bin/sh\necho pontra-test\n' > %{buildroot}/usr/bin/pontra
chmod 755 %{buildroot}/usr/bin/pontra
%files
/usr/bin/pontra
EOF
rpmbuild --quiet --define "_topdir $work/rpmbuild" -bb "$work/rpmbuild/SPECS/pontra.spec"
cp "$work"/rpmbuild/RPMS/x86_64/*.rpm "$rel/"

# A throwaway signing key.
export GNUPGHOME="$work/gnupg"
mkdir -m 700 "$GNUPGHOME"
gpg --batch --quiet --passphrase '' --quick-gen-key 'Pontra test <test@example.com>' rsa4096 sign never
REPO_KEY=$(gpg --batch --armor --export-secret-keys)
gpg --batch --armor --export > "$work/pontra.asc"
export REPO_KEY
unset GNUPGHOME TAURI_SIGNING_PRIVATE_KEY

bash "$root/scripts/linux-repos.sh" "$rel"

# The layout pontra.dev's redirects give.
web="$work/web"
mkdir -p "$web/apt/dists/stable/main/binary-amd64" "$web/apt/pool" "$web/rpm/repodata" "$web/linux"
for f in InRelease Release Release.gpg; do cp "$rel/apt-$f" "$web/apt/dists/stable/$f"; done
for f in Packages Packages.gz; do cp "$rel/apt-$f" "$web/apt/dists/stable/main/binary-amd64/$f"; done
cp "$rel"/*.deb "$web/apt/pool/"
for f in "$rel"/rpm-repodata-*; do cp "$f" "$web/rpm/repodata/${f##*/rpm-repodata-}"; done
cp "$rel"/*.rpm "$web/rpm/"
cp "$work/pontra.asc" "$web/linux/pontra.asc"
sed 's#https://pontra.dev#http://localhost:8765#' "$root/site/public/linux/pontra.repo" > "$web/linux/pontra.repo"

(cd "$web" && python3 -m http.server 8765 > /dev/null 2>&1) &
server=$!
sleep 1

echo "apt on Ubuntu:"
docker run --rm --network host ubuntu:24.04 bash -euo pipefail -c '
  apt-get update -qq && apt-get install -y -qq curl ca-certificates > /dev/null
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSLo /etc/apt/keyrings/pontra.asc http://localhost:8765/linux/pontra.asc
  echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/pontra.asc] http://localhost:8765/apt stable main" > /etc/apt/sources.list.d/pontra.list
  apt-get update -qq
  apt-get install -y -qq pontra > /dev/null
  pontra'

echo "dnf on Fedora:"
docker run --rm --network host fedora:41 bash -euo pipefail -c '
  curl -fsSLo /etc/yum.repos.d/pontra.repo http://localhost:8765/linux/pontra.repo
  dnf install -y -q Pontra > /dev/null
  pontra'

echo "Both installed, signatures checked."
