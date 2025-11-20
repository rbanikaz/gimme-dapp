#!/usr/bin/env bash
set -euo pipefail

: "${IMAGE_NAME:=hello-sol-dapp-world}"
: "${TAG:=latest}"
: "${SOLANA_VERSION:=v1.18.18}"
: "${ANCHOR_VERSION:=0.29.0}"

export IMAGE_NAME TAG SOLANA_VERSION ANCHOR_VERSION

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOLANA_CONFIG_DIR="${HOME}/.config/solana"
TMP_MOUNT="${ROOT_DIR}/.docker-tmp"

BUILD_IMAGE=1
CMD=("$@")

if [[ "${1:-}" == "--no-build" ]]; then
  echo "Skipping docker build as requested (--no-build)."
  BUILD_IMAGE=0
  CMD=("${@:2}")
fi

if [[ $BUILD_IMAGE -eq 1 ]]; then
  echo "Building Docker image ${IMAGE_NAME}:${TAG} using Solana ${SOLANA_VERSION} and Anchor ${ANCHOR_VERSION}..."
  docker build \
    --build-arg SOLANA_VERSION="${SOLANA_VERSION}" \
    --build-arg ANCHOR_VERSION="${ANCHOR_VERSION}" \
    -t "${IMAGE_NAME}:${TAG}" \
    "${ROOT_DIR}"
fi

# Default to bash if no command left after stripping flags
if [[ ${#CMD[@]} -eq 0 ]]; then
  CMD=("bash")
fi

mkdir -p "${TMP_MOUNT}"
chmod 1777 "${TMP_MOUNT}"

echo "Starting container..."
docker run --rm -it \
  -v "${ROOT_DIR}:/workdir" \
  -v "${SOLANA_CONFIG_DIR}:/root/.config/solana" \
  -v "${TMP_MOUNT}:/tmp" \
  -w /workdir \
  -e SOLANA_VERSION \
  -e ANCHOR_VERSION \
  -e ANCHOR_WALLET="/root/.config/solana/hello-devnet.json" \
  "${IMAGE_NAME}:${TAG}" \
  "${CMD[@]}"
