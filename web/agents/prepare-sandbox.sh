#!/bin/sh
# Create the private, credential-free worker filesystem once per renderer revision.
set -eu
cd "$(dirname "$0")/.."
sh agents/package-renderer.sh
sb="floor-base-$(date +%s)"
vercel sandbox create --name "$sb" --timeout 10m --vcpus 4 --scope s4m3rs-projects
vercel sandbox cp "$PWD/.factory-input/project.tgz" "$sb":/tmp/render.tar.gz
vercel sandbox exec --sudo "$sb" -- sh -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libnss3 libnspr4'
vercel sandbox exec "$sb" -- bash -lc 'set -e; tar -xzf /tmp/render.tar.gz 2>/dev/null; npm ci --no-fund --no-audit; npm install --no-audit --no-fund --no-save @fontsource/geist-mono @fontsource/mona-sans @fontsource/jetbrains-mono @fontsource/instrument-serif @fontsource/inter-tight @fontsource/geist @fontsource/pixelify-sans @fontsource/silkscreen @fontsource/press-start-2p @fontsource/bricolage-grotesque; npx --no-install remotion browser ensure; npm install --prefix /vercel/floor-runtime --no-fund --no-audit droid@1.33.0 @factory/droid-sdk@0.12.0 zod@3.25.76; /vercel/floor-runtime/node_modules/.bin/droid --version'
vercel sandbox snapshot --stop --expiration 7d "$sb"
