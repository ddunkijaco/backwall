#!/bin/sh
# Makes clang-19 and wasm-ld-19 available on Debian or Ubuntu. Does nothing when they already run,
# so a persistent CI runner only installs them once. Works as root or with sudo.
set -eu
works() { clang-19 --version >/dev/null 2>&1 && wasm-ld-19 --version >/dev/null 2>&1; }
if works; then
  echo "clang-19 and wasm-ld-19 are already installed"
  exit 0
fi
if [ "$(id -u)" -eq 0 ]; then as_root=env; else as_root="sudo env"; fi
# Finish any install that an earlier, cancelled job left half done.
$as_root DEBIAN_FRONTEND=noninteractive dpkg --configure -a
$as_root apt-get update -qq
$as_root DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends clang-19 lld-19
works || { echo "clang-19 or wasm-ld-19 still doesn't run" >&2; exit 1; }
clang-19 --version | head -n 1
