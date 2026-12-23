#!/bin/sh
# Prints one SHA-256 for a folder: every file's path and contents. Fails if the folder is empty.
set -eu
cd "$1"
list=$(find . -type f | LC_ALL=C sort)
[ -n "$list" ] || { echo "no files in $1" >&2; exit 1; }
printf '%s\n' "$list" | while IFS= read -r file; do sha256sum "$file"; done | sha256sum | cut -d ' ' -f 1
