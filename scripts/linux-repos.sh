#!/usr/bin/env bash
# Builds the signed apt and dnf repositories for one release.
#
#   scripts/linux-repos.sh <dir>
#
# <dir> holds the release's .deb and .rpm. The script signs the .rpm, then
# writes the repository files next to them with flat names, ready to upload
# as release assets:
#
#   apt-InRelease  apt-Release  apt-Release.gpg  apt-Packages  apt-Packages.gz
#   rpm-repodata-repomd.xml  rpm-repodata-repomd.xml.asc  rpm-repodata-<name>
#
# pontra.dev/apt and pontra.dev/rpm redirect to these files on the latest
# release (see site/next.config.ts), so each release carries its own
# repository and nothing else has to be hosted.
#
# Needs: REPO_KEY (the armored private key, no passphrase), gpg, rpmsign,
# apt-ftparchive and createrepo_c. With TAURI_SIGNING_PRIVATE_KEY set, the
# .rpm's update signature is made again after signing, since signing changes
# the file.
set -euo pipefail

dir=$(cd "$1" && pwd)
deb=$(ls "$dir"/*.deb)
rpm=$(ls "$dir"/*.rpm)

GNUPGHOME=$(mktemp -d)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
printf '%s\n' "$REPO_KEY" | gpg --batch --quiet --import
key=$(gpg --list-secret-keys --with-colons | awk -F: '/^fpr/ { print $10; exit }')

# The .rpm itself carries a signature, so dnf's gpgcheck can verify it.
rpmsign --define "_gpg_name $key" --define "_gpg_path $GNUPGHOME" --addsign "$rpm" > /dev/null
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  rm -f "$rpm.sig"
  (cd "$(dirname "$0")/../crates/pontra-app" && pnpm exec tauri signer sign --password '' "$rpm" > /dev/null)
  test -s "$rpm.sig"
fi

work=$(mktemp -d)

# apt: one suite, "stable", with one component, "main".
apt="$work/apt"
mkdir -p "$apt/pool" "$apt/dists/stable/main/binary-amd64"
cp "$deb" "$apt/pool/"
(cd "$apt" && apt-ftparchive packages pool > dists/stable/main/binary-amd64/Packages)
gzip -9kn "$apt/dists/stable/main/binary-amd64/Packages"
(cd "$apt/dists/stable" && apt-ftparchive \
  -o APT::FTPArchive::Release::Origin=Pontra \
  -o APT::FTPArchive::Release::Label=Pontra \
  -o APT::FTPArchive::Release::Suite=stable \
  -o APT::FTPArchive::Release::Codename=stable \
  -o APT::FTPArchive::Release::Architectures=amd64 \
  -o APT::FTPArchive::Release::Components=main \
  -o "APT::FTPArchive::Release::Description=Pontra, from pontra.dev" \
  release . > "$work/Release")
mv "$work/Release" "$apt/dists/stable/Release"
gpg --batch --yes --local-user "$key" --clearsign -o "$apt/dists/stable/InRelease" "$apt/dists/stable/Release"
gpg --batch --yes --local-user "$key" --armor --detach-sign -o "$apt/dists/stable/Release.gpg" "$apt/dists/stable/Release"
for f in InRelease Release Release.gpg; do cp "$apt/dists/stable/$f" "$dir/apt-$f"; done
for f in Packages Packages.gz; do cp "$apt/dists/stable/main/binary-amd64/$f" "$dir/apt-$f"; done

# dnf: plain file names, so the redirects can find them.
yum="$work/rpm"
mkdir -p "$yum"
cp "$rpm" "$yum/"
createrepo_c --quiet --simple-md-filenames --no-database --general-compress-type=gz "$yum"
gpg --batch --yes --local-user "$key" --armor --detach-sign -o "$yum/repodata/repomd.xml.asc" "$yum/repodata/repomd.xml"
for f in "$yum"/repodata/*; do cp "$f" "$dir/rpm-repodata-$(basename "$f")"; done

rm -rf "$work"
ls "$dir" | grep -E '^(apt|rpm)-' | sed 's/^/  /'
