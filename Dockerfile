# syntax=docker/dockerfile:1

FROM node:20-bookworm

ARG DEBIAN_FRONTEND=noninteractive
ARG SOLANA_VERSION=v1.18.18
ARG ANCHOR_VERSION=0.29.0
ARG RUST_VERSION=1.82.0
ARG PLATFORM_TOOLS_VERSION=v1.47

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      bzip2 \
      build-essential \
      ca-certificates \
      curl \
      git \
      jq \
      libssl-dev \
      libudev-dev \
      pkg-config \
      python3 \
      python3-pip && \
    rm -rf /var/lib/apt/lists/*

# Install Rust toolchain (Anchor pulls deps that now require Rust ≥1.82)
RUN curl https://sh.rustup.rs -sSf | sh -s -- -y --no-modify-path && \
    /root/.cargo/bin/rustup toolchain install ${RUST_VERSION} && \
    /root/.cargo/bin/rustup default ${RUST_VERSION} && \
    /root/.cargo/bin/rustup component add --toolchain ${RUST_VERSION} rustfmt clippy

ENV PATH="/root/.cargo/bin:${PATH}"
ENV RUSTUP_TOOLCHAIN=${RUST_VERSION}

# Install Solana CLI into the default layout so sdk/bpf paths exist
ENV SOLANA_INSTALL_ROOT="/root/.local/share/solana/install"
RUN curl --fail --location --retry 5 --retry-delay 5 \
      "https://github.com/solana-labs/solana/releases/download/${SOLANA_VERSION}/solana-release-x86_64-unknown-linux-gnu.tar.bz2" \
      -o /tmp/solana-release.tar.bz2 && \
    tar -xjf /tmp/solana-release.tar.bz2 -C /tmp && \
    SOLANA_RELEASE_DIR="${SOLANA_INSTALL_ROOT}/releases/${SOLANA_VERSION}/solana-release" && \
    mkdir -p "$(dirname "${SOLANA_RELEASE_DIR}")" && \
    rm -rf "${SOLANA_RELEASE_DIR}" && \
    mv /tmp/solana-release "${SOLANA_RELEASE_DIR}" && \
    ACTIVE_RELEASE="${SOLANA_INSTALL_ROOT}/active_release" && \
    ln -sfn "${SOLANA_RELEASE_DIR}" "${ACTIVE_RELEASE}" && \
    rm -rf /tmp/solana-release* && \
    "${ACTIVE_RELEASE}/bin/solana" --version

ENV PATH="${SOLANA_INSTALL_ROOT}/active_release/bin:${PATH}"

# Ensure Solana's dependency installer pulls the newer platform-tools release
# NOTE: cargo-build-sbf v1.18.18 has v1.41 hardcoded, so we symlink v1.47 -> v1.41
ARG CACHEBUST=1
RUN SOLANA_RELEASE_DIR="${SOLANA_INSTALL_ROOT}/releases/${SOLANA_VERSION}/solana-release" && \
    INSTALL_SCRIPT="${SOLANA_RELEASE_DIR}/bin/sdk/sbf/scripts/install.sh" && \
    test -f "${INSTALL_SCRIPT}" || { echo "ERROR: install script not found at ${INSTALL_SCRIPT}"; exit 1; } && \
    sed -i "s/version=v1\\.41/version=${PLATFORM_TOOLS_VERSION}/" "${INSTALL_SCRIPT}" && \
    DEPS_DIR="${SOLANA_RELEASE_DIR}/bin/sdk/sbf/dependencies" && \
    mkdir -p "${DEPS_DIR}" && \
    cd "${DEPS_DIR}" && \
    bash "${INSTALL_SCRIPT}" && \
    SOLANA_PLATFORM_TOOLS_CACHE="${HOME}/.cache/solana/${PLATFORM_TOOLS_VERSION}/platform-tools" && \
    test -d "${SOLANA_PLATFORM_TOOLS_CACHE}" || { echo "ERROR: platform-tools not found at ${SOLANA_PLATFORM_TOOLS_CACHE}"; exit 1; } && \
    "${SOLANA_PLATFORM_TOOLS_CACHE}/rust/bin/rustc" --version && \
    rm -rf "${DEPS_DIR}/bpf-tools" && \
    cp -R "${SOLANA_PLATFORM_TOOLS_CACHE}" "${DEPS_DIR}/bpf-tools" && \
    echo "Copied platform-tools to ${DEPS_DIR}/bpf-tools" && \
    "${DEPS_DIR}/bpf-tools/rust/bin/rustc" --version && \
    SOLANA_BPF_DEPS="${SOLANA_RELEASE_DIR}/bin/sdk/bpf/dependencies" && \
    mkdir -p "${SOLANA_BPF_DEPS}" && \
    rm -rf "${SOLANA_BPF_DEPS}/bpf-tools" && \
    cp -R "${SOLANA_PLATFORM_TOOLS_CACHE}" "${SOLANA_BPF_DEPS}/bpf-tools" && \
    echo "Copied platform-tools to ${SOLANA_BPF_DEPS}/bpf-tools" && \
    "${SOLANA_BPF_DEPS}/bpf-tools/rust/bin/rustc" --version && \
    rustup toolchain uninstall solana 2>/dev/null || true && \
    rustup toolchain link solana "${SOLANA_PLATFORM_TOOLS_CACHE}/rust" && \
    rustup run solana rustc --version && \
    rm -rf "${HOME}/.cache/solana/v1.41" && \
    ln -s "${HOME}/.cache/solana/${PLATFORM_TOOLS_VERSION}" "${HOME}/.cache/solana/v1.41" && \
    cargo-build-sbf --version

# Install Anchor CLI from source with pinned dependency overrides (time/base64ct)
RUN git clone https://github.com/coral-xyz/anchor.git /tmp/anchor-src && \
    cd /tmp/anchor-src && \
    git checkout "v${ANCHOR_VERSION}" && \
    cargo update -p time --precise 0.3.36 && \
    cargo update -p base64ct --precise 1.7.1 && \
    cargo install --locked --path cli && \
    cd / && rm -rf /tmp/anchor-src && \
    anchor --version

WORKDIR /workdir

# Copy npm manifests first for optimal caching (changes to these invalidate npm install)
COPY package.json ./
COPY app/package.json ./app/

# Install npm dependencies (this layer will cache unless package.json files change)
RUN npm install && npm run app:install

# Copy Rust/Anchor configs and source code (changes here won't invalidate npm install)
# Note: tsconfig.json, Anchor.toml, Cargo.toml, and Makefile are NOT copied here 
# since they're mounted as volumes at runtime, allowing changes without rebuild
COPY app/tsconfig.json app/vite.config.ts app/index.html ./app/
COPY scripts ./scripts
COPY tests ./tests
COPY programs ./programs
COPY app/src ./app/src

CMD ["bash"]
