#!/bin/sh
# Checks and tests the Blood source, then compiles it to build/backwall.wasm.
# Needs `blood` 0.0.20 and LLVM 19 or newer (clang and wasm-ld); see tools/install-toolchain.sh
# and tools/install-llvm.sh.
# Set BLOOD, BLOOD_CC or BLOOD_WASM_LD when they aren't on PATH under their usual names.
set -eu
cd "$(dirname "$0")/.."
blood=${BLOOD:-blood}
want=0.0.20
have=$("$blood" --version | awk '{ print $2; exit }')
[ "$have" = "$want" ] || { echo "need blood $want, found '$have'" >&2; exit 1; }
: "${BLOOD_CC:=$(command -v clang-19 || command -v clang)}"
: "${BLOOD_WASM_LD:=$(command -v wasm-ld-19 || command -v wasm-ld)}"
export BLOOD_CC BLOOD_WASM_LD
mkdir -p build
cd game
"$blood" check
"$blood" lint
"$blood" test
"$blood" build backwall --target wasm32-unknown-unknown --emit cdylib --opt 3 -o ../build/backwall.wasm
