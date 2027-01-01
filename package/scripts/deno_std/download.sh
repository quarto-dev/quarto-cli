#!/usr/bin/env bash
SCRIPT_PATH=$( cd -- "$( dirname -- "${BASH_SOURCE[0]}" )" &> /dev/null && pwd )
source "$SCRIPT_PATH/../common/utils.sh"
source "$SCRIPT_PATH/../../../configuration"
source "$SCRIPT_PATH/../../src/set_package_paths.sh"

if [ -z "$QUARTO_DENO" ]; then
  export QUARTO_DENO="$QUARTO_DIST_PATH/bin/tools/$DENO_ARCH_DIR/deno"
fi


export DENO_DIR="$QUARTO_SRC_PATH/resources/deno_std/cache"
# deno_std.lock is frozen: a stale lockfile fails the download instead of being
# rewritten. package/scripts/deno_std/lock.sh updates it.
FROZEN_FLAG="--frozen"
if [ "$1" == "--update-lock" ]; then
  FROZEN_FLAG="--frozen=false"
  shift
fi
"$QUARTO_DENO" cache --allow-import --no-config --unstable-ffi --lock "$QUARTO_SRC_PATH/resources/deno_std/deno_std.lock" $FROZEN_FLAG "$@" "$QUARTO_PACKAGE_PATH/scripts/deno_std/deno_std.ts"