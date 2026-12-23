#!/bin/sh
# Downloads the pinned Blood compiler into a folder and checks it against a hash kept here.
# Usage: tools/install-toolchain.sh DIR   (then put DIR on PATH)
# LLVM 19 comes from the system: see tools/install-llvm.sh.
set -eu
dir=${1:?usage: install-toolchain.sh DIR}
version=0.0.20
sha256=84c56ebaf9043debfb346ecb1e1463bfe58f95ad533884f2b26b890d7d7d91c7
[ "$(uname -sm)" = "Linux x86_64" ] || { echo "this script only knows the Linux x86-64 build" >&2; exit 1; }
mkdir -p "$dir"
archive="$dir/blood.tar.gz"
curl -fsSL --proto '=https' --retry 3 -o "$archive" \
  "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-linux-x86_64.tar.gz"
echo "$sha256  $archive" | sha256sum -c -
tar -xzf "$archive" -C "$dir"
rm "$archive"
"$dir/blood" --version
