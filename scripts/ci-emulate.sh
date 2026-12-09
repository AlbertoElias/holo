#!/usr/bin/env bash
# Runs a command in a Linux container sized like a public repository's hosted
# CI runner (4 CPUs, 16 GB, Node 24, Chromium with its system libraries), against a copy of the
# current working tree including uncommitted edits. Use it when a failure seen
# on CI does not reproduce with the tests run directly on this machine.
#
#   scripts/ci-emulate.sh pnpm run test:xr:viewer
#   CI_EMULATE_CPUS=0 scripts/ci-emulate.sh pnpm run test:xr:capture
#   XR_SHARD=1/2 scripts/ci-emulate.sh pnpm run test:xr:capture
#   CI_EMULATE_LOAD=2 scripts/ci-emulate.sh pnpm --filter @holoim/web exec playwright test e2e/x.spec.ts --repeat-each=5
#
# CI_EMULATE_LOAD=N runs N busy loops on the container's CPUs beside the
# command, a runner starved the way a loaded host starves it. A check whose
# deadline is wall-clock time while the page's own clock (frames, a mixer, a
# UI timer) runs slower fails here instead of on hosted CI.
#
# CPUs are pinned with --cpuset-cpus rather than --cpus so the harness sees
# 4 CPUs (os.availableParallelism) and picks the same concurrency as CI.
# The container is linux/amd64 like the runner (CI_EMULATE_PLATFORM to
# change it); on Apple silicon it runs under emulation. The pnpm store,
# Playwright browsers, ffmpeg, KTX and the Quick Look tools' virtualenv live
# in named volumes, so only the first run downloads them; the architecture-
# specific ones are named per platform, since an install marked complete for
# one architecture is never redone for another (B-024: an arm64 chromium-1208
# beside an x86 headless shell left the pipeline without a browser). Outputs
# are copied back to output/ci-emulate/.
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: scripts/ci-emulate.sh <command...>" >&2
  exit 2
fi

root="$(git rev-parse --show-toplevel)"

# One emulation at a time: one asks for 16 GB, more than Docker's VM usually
# has, and overlapping emulations crash pages and time out navigations. An
# emulation also takes one of the machine's check slots, which verify:pr runs
# share (scripts/verify-lock.ts, docs/features/archive/verify-slots.md). A waiter
# prints who holds the emulation lock or the slots. CI_EMULATE_NO_LOCK=1
# skips both.
if [ -z "${CI_EMULATE_NO_LOCK:-}" ] && [ -z "${CI_EMULATE_LOCKED:-}" ]; then
  export CI_EMULATE_LOCKED=1
  exec "$root/node_modules/.bin/tsx" "$root/scripts/verify-lock.ts" ci-emulate --emulation -- "$0" "$@"
fi
cpus="${CI_EMULATE_CPUS:-0-3}"
# A hosted runner has 16 GB; Docker Desktop may have less, and two emulations
# at once then overcommit it (crashed pages, navigation timeouts), so the
# emulation lock above runs one at a time.
memory="${CI_EMULATE_MEMORY:-16g}"
load="${CI_EMULATE_LOAD:-0}"
# Node sizes its default heap from the memory it sees: about 4 GB on a 16 GB
# runner, but about 2 GB in a smaller Docker Desktop VM, where the viewer's
# Vite build then runs out of heap. Give it the runner's heap.
node_heap="${CI_EMULATE_NODE_HEAP:-4096}"
case "$node_heap" in ''|*[!0-9]*) echo "CI_EMULATE_NODE_HEAP must be a whole number of MB" >&2; exit 2 ;; esac
case "$load" in ''|*[!0-9]*) echo "CI_EMULATE_LOAD must be a whole number" >&2; exit 2 ;; esac
image="${CI_EMULATE_IMAGE:-node:24-bookworm}"
platform="${CI_EMULATE_PLATFORM:-linux/amd64}"
arch="${platform#linux/}"
arch="${arch//\//-}"
pnpm_version="$(sed -n 's/^  PNPM_VERSION: //p' "$root/.github/workflows/ci.yml")"
out="$root/output/ci-emulate"
mkdir -p "$out"

printf -v cmd '%q ' "$@"

# Test settings set on the host reach the container, so
# `XR_SHARD=1/2 scripts/ci-emulate.sh pnpm run test:xr:capture` runs one slice and
# `RUN_E2E_PIPELINE=1 scripts/ci-emulate.sh …` runs the pipeline specs (without it they skip).
env_args=()
while IFS= read -r name; do
  case "$name" in
    XR_*|HOLOIM_*|RUN_E2E_*|E2E_*|BODY_REPLAY_*|HAND_REPLAY_*|AR_RECORD_*|FACE_*|CAPTURE_IWER_*|VITE_IWER_*) env_args+=(-e "$name") ;;
  esac
done < <(compgen -e)

docker run --rm --init --platform "$platform" \
  --cpuset-cpus="$cpus" --memory="$memory" --shm-size=2g \
  -e CI=true -e HOME=/root -e NODE_OPTIONS="--max-old-space-size=${node_heap}" ${env_args[@]+"${env_args[@]}"} \
  -v "$root":/src:ro \
  -v "$out":/out \
  -v holoim-ci-pnpm-store:/root/.local/share/pnpm/store \
  -v "holoim-ci-playwright-$arch":/root/.cache/ms-playwright \
  -v "holoim-ci-usdz-venv-$arch":/root/.venv-usdz \
  -v "holoim-ci-ktx-$arch":/root/.ktx \
  -v holoim-ci-ffmpeg:/root/.cache/ffmpeg-static \
  "$image" bash -euo pipefail -c "
    apt-get update -qq >/dev/null
    # rsync for the copy; Python and ffmpeg for the Quick Look conversion the
    # pipeline checks run, ffmpeg from the same pinned build as CI's jobs.
    apt-get install -y -qq rsync python3-venv bzip2 >/dev/null
    /src/scripts/ci-ffmpeg.sh
    # KTX-Software, which capture's builds use to compress textures, as CI's
    # setup action installs it (the release matching this machine's arch).
    if [ ! -x /root/.ktx/bin/ktx ]; then
      case \$(uname -m) in aarch64) ktx_arch=arm64 ;; *) ktx_arch=x86_64 ;; esac
      curl -fsSL \"https://github.com/KhronosGroup/KTX-Software/releases/download/v4.4.2/KTX-Software-4.4.2-Linux-\${ktx_arch}.tar.bz2\" \\
        | tar -xj -C /root/.ktx --strip-components=1
    fi
    export PATH=/root/.ktx/bin:\$PATH
    rsync -a --exclude node_modules --exclude .worktrees --exclude output \
      --exclude .git --exclude 'apps/*/output' --exclude 'apps/*/dist' \
      --exclude 'apps/*/test-results' /src/ /work/
    cd /work
    corepack enable >/dev/null
    corepack prepare pnpm@${pnpm_version} --activate >/dev/null
    pnpm install --frozen-lockfile
    cp apps/viewer-api/.env.example apps/viewer-api/.env
    pnpm --filter @holoim/api prisma:generate
    # Chromium and the headless shell the viewer's suites (pipeline included)
    # launch, through the viewer's own Playwright, then a launch to prove it.
    pnpm --filter @holoim/capture exec playwright install --with-deps chromium
    pnpm --filter @holoim/web exec playwright install chromium chromium-headless-shell
    (cd apps/viewer-web && node -e \"require('@playwright/test').chromium.launch().then((b) => b.close())\")
    [ -x /root/.venv-usdz/bin/python3 ] || python3 -m venv /root/.venv-usdz
    /root/.venv-usdz/bin/pip install -q -r apps/viewer-api/tools/requirements.txt
    export PATH=/root/.venv-usdz/bin:\$PATH
    hogs=()
    for _ in \$(seq 1 ${load}); do (while :; do :; done) & hogs+=(\$!); done
    [ ${load} -gt 0 ] && echo \"[ci-emulate] ${load} busy loop(s) on the container's CPUs\"
    status=0
    ${cmd} || status=\$?
    [ \${#hogs[@]} -gt 0 ] && kill \"\${hogs[@]}\" 2>/dev/null || true
    for d in output apps/*/output apps/*/test-results apps/*/playwright-report; do
      [ -d \"\$d\" ] && mkdir -p \"/out/\$d\" && cp -a \"\$d/.\" \"/out/\$d/\"
    done
    exit \$status
  "
