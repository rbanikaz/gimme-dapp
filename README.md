# Hello sol dApp World!

A minimal Solana dApp demonstrating an Anchor program that prints "Hello sol dApp World!", a React + Vite front end that invokes the program, and Bundlr tooling to deploy the static site to Arweave.

## Docker workflow

The Docker image bundles Node.js, the Solana CLI, Rust toolchain, and Anchor. Build and launch an interactive container:

```bash
./scripts/run_docker.sh           # builds image and opens a shell
./scripts/run_docker.sh --no-build # reuse existing image
```

Default behaviour mounts the current project to `/workdir` inside the container and shares your host Solana config (`~/.config/solana`). Override image metadata with environment variables:

- `TAG`: retag the image (default `latest`)
- `SOLANA_VERSION`: Solana release tag (default `v1.18.18`)
- `ANCHOR_VERSION`: Anchor CLI version (default `0.29.0`)

Once inside the container, run the usual `make`/`npm` commands (the rest of this README assumes you are in that environment).

> **Note:** The Docker image installs Anchor CLI from source without Cargo’s `--locked` flag so it can pick up dependency patches required by newer Rust toolchains. This mirrors the upstream guidance for Anchor v0.29+ and avoids build failures on modern `rustc` releases.

## Anchor program

Build, deploy, and test the Anchor program:

```bash
make anchor-build                  # anchor build
make anchor-test                   # anchor test (against local validator by default)
make anchor-deploy                 # deploy to devnet (uses wallet from Anchor.toml)
```

`Anchor.toml` is configured for devnet and uses the wallet at `~/.config/solana/hello-devnet.json`. Update the placeholder program ID (`HelloSo1DAppWor1d…`) after deploying the program for the first time.

## Front end

Run the development server or build static assets:

```bash
make app-dev     # cd app && npm run dev
make app-build   # cd app && npm run build (outputs to app/dist)
```

The UI uses wallet adapter components and calls the Anchor program via the client in `app/src/lib/helloClient.ts`.

## Wallet utilities

Generate a devnet wallet and optionally airdrop SOL:

```bash
npm run wallet:create
npm run wallet:create:airdrop -- --sol 2 --cluster devnet
make get-devnet-wallet   # installs deps if needed, then funds ~/.config/solana/hello-devnet.json (reuses existing key unless --force)
```

Flags:

- `--out` path to save the Keypair JSON (defaults to `~/.config/solana/hello-sol-dapp-world.json`)
- `--cluster` (`devnet` | `mainnet-beta` | `localnet`)
- `--endpoint` custom RPC URL
- `--airdrop` request an airdrop (not available on mainnet)
- `--sol` amount of SOL to request when `--airdrop` is set

## Deploying to Arweave via Bundlr

`BUNDLR_KEYPAIR`, `BUNDLR_NODE`, `BUNDLR_PROVIDER_URL`, and `BUNDLR_CURRENCY` can be set via environment variables (a `.env` file is supported). By default the script uses the generated wallet file and the public Bundlr Solana node.

```bash
npm run app:build
npm run bundlr:deploy -- --dir app/dist
```

Use `--build` to run the Vite build automatically and `--dry-run` to only estimate cost. The script reports the manifest ID and gateway URL once uploaded.

## Verification

- **Program tests**: `make anchor-test`
- **Front-end build**: `make app-build`
- **End-to-end**: `npm run verify` (builds Anchor program and Vite app)

The repository was authored without executing builds/tests because the environment lacks Rust/Anchor and Solana toolchains. Run the commands above locally once tooling is installed.

## Next steps

1. Deploy the Anchor program to devnet and record the new program ID in `Anchor.toml`, `programs/hello_dapp/src/lib.rs`, and `app/src/lib/idl/hello_dapp.json`.
2. Update the front end (and `helloClient.ts`) with the finalized program address.
3. Rebuild the UI and deploy it to Arweave using `npm run bundlr:deploy`.
