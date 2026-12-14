#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p .factory-input
# Copy only the rendering code and public assets. Never send the original .env or the git checkout.
COPYFILE_DISABLE=1 tar -C "${FACTORY_VIDEO_ROOT:-$HOME/Documents/github/zelto/video-creation}" -czf "$PWD/.factory-input/project.tgz" src public/brand public/fonts public/product public/integrations package.json package-lock.json tsconfig.json remotion.config.ts scripts/render.mjs
