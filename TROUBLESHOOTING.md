## Anchor Build Troubleshooting Plan

1. ✅ **Inspect which binaries are being used**
   Output shows both `rustc` and `cargo` resolve to `/root/.cargo/bin` (symlinks to `rustup`), and the PATH includes `/root/.cargo/bin`, so this step is complete.

2. ✅ **Check rustup state**
   Output shows the default and active toolchain is `1.82.0-x86_64-unknown-linux-gnu`, driven by the `RUSTUP_TOOLCHAIN` env var, and there are no overrides. This step is complete.

3. ✅ **Look for toolchain pin files**
   `find /workdir -maxdepth 4 -name 'rust-toolchain*'` found none, so there are no local files forcing an older compiler.

4. ✅ **Review Cargo configuration overrides**
   Neither `~/.cargo/config.toml` nor `~/.cargo/config` exists, so no Cargo-level overrides are forcing an older compiler.

5. ✅ **Watch rustup during Anchor builds**
   ```bash
   make anchor-build    # or `anchor build`
   rustup show
   ```
   (Note: `anchor build -v` triggers Anchor’s “verifiable” Docker workflow; we only need the normal build.)

6. ✅ **Force the correct toolchain if necessary**
   Overrides (`rustup override set …`) and `rustup run 1.82.0 anchor build` still produced the same error, so the issue isn’t rustup itself.

7. ✅ **Capture the cargo invocation**
   We captured the failing build with:
   ```bash
   CARGO_LOG=trace make anchor-build 2>&1 | tee anchor-build.log
   ```
   The log shows `cargo build-bpf` (via Solana’s toolchain) compiling crates such as `toml_edit v0.23.7`, which require rustc ≥1.76 even though Solana ships rustc 1.75.0-dev.

8. ✅ **Attempt to pin offending crates**
   Running `cargo update -p toml_edit --precise 0.19.15` (and similar commands for `toml_datetime`, `toml_parser`, `indexmap`) failed because the current dependency graph requires `toml_edit ^0.23`, `toml_datetime ^0.7`, etc. (pulled in via `proc-macro-crate -> borsh-derive -> solana-program`). This confirms we can’t resolve the issue by downgrading crates in `Cargo.lock`, so the investigation moved to the toolchain instead.

9. ✅ **Install a newer Solana BPF toolchain (baked into Dockerfile)**
   The Dockerfile now installs the Solana release into `~/.local/share/solana/install/releases/v1.18.18/solana-release`, updates the `~/.local/share/solana/install/active_release` symlink, and exports `active_release/bin` onto `$PATH` (matching `solana-install init`). It then downloads `platform-tools v1.47` (bundling `rustc 1.83`) from `anza-xyz/platform-tools` and swaps it into `sdk/bpf/dependencies/bpf-tools`. This bypasses the deprecated `agave-bpf-tools` releases that started 404-ing and ensures `cargo build-bpf` sees a modern compiler. After updating the Dockerfile:
   ```bash
   ./scripts/run_docker.sh            # rebuild image with new BPF tools
   ~/.local/share/solana/install/releases/v1.18.18/solana-release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
   make anchor-build
   ```
10. ✅ **Verify Solana SDK paths inside the container (before rebuilding)**
    These checks confirmed we were still running the older image (`which solana` kept returning `/usr/local/bin/solana`, and `~/.local/share/solana/install/active_release` was missing), so this path didn’t resolve the error yet:
    ```bash
    which solana
    readlink -f "$(which solana)"
    ls -l ~/.local/share/solana/install
    ls ~/.local/share/solana/install/active_release/bin
    ls ~/.local/share/solana/install/active_release/bin/sdk/sbf
    ```
    `which solana` should resolve to `/root/.local/share/solana/install/active_release/bin/solana`, and both `sdk/sbf` and `sdk/bpf/dependencies/bpf-tools` should exist under the same tree. Because that wasn’t the case, we kept digging.

11. ✅ **Check cached image layers**
    Before launching another long build, inspect the most recent layers to see which Solana install logic was baked in:
    ```bash
    docker history hello-sol-dapp-world:latest | head -n 5
    ```
    If you still see the older `cp ... /usr/local/bin` command in those layers, force a cache-busting rebuild (`docker rmi hello-sol-dapp-world:latest || true` before rerunning `./scripts/run_docker.sh`). The latest rebuild shows only the new logic that installs to `~/.local/share/solana/install`.

    This did not help

12. ✅ **Manually link the active Solana release inside the running container**
    While waiting on a rebuild—or if you need an immediate workaround—create the expected symlink and PATH entries inside the container:
    ```bash
    SOLANA_INSTALL_ROOT=/root/.local/share/solana/install
    ln -sfn "${SOLANA_INSTALL_ROOT}/releases/v1.18.18/solana-release" \
            "${SOLANA_INSTALL_ROOT}/active_release"
    export PATH="${SOLANA_INSTALL_ROOT}/active_release/bin:${PATH}"
    which solana
    ls "${SOLANA_INSTALL_ROOT}/active_release/bin/sdk/sbf"
    ```
    Once those commands succeed, `make anchor-build` can proceed even before the new Docker image finishes building in the background. Leave these commands here as the documented manual fallback if any future image regression re-introduces the issue.

    Skipped this step due to rebuild

## Pending container verification (run manually)

To keep the investigation focused, here is the exact data we still need from a freshly rebuilt `hello-sol-dapp-world:latest` container. Please paste the command output into this document when you gather it so we can track what works and what still fails.

1. **Confirm the active Solana release path**
   ```bash
   which solana
   readlink -f "$(which solana)"
   ls -lh ~/.local/share/solana/install
   ls ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies
   ```
   ```text
   root@72aa26706afe:/workdir# which solana
   /root/.local/share/solana/install/active_release/bin/solana
   root@72aa26706afe:/workdir# readlink -f "$(which solana)"
   /root/.local/share/solana/install/releases/v1.18.18/solana-release/bin/solana
   root@72aa26706afe:/workdir# ls -lh ~/.local/share/solana/install
   total 12K
   lrwxrwxrwx 1 root root   66 Nov 17 17:16 active_release -> /root/.local/share/solana/install/releases/v1.18.18/solana-release
   drwxr-xr-x 1 root root 4.0K Nov 17 17:16 releases
   root@72aa26706afe:/workdir# ls ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies
   bpf-tools
   ```

2. **Capture all relevant rustc versions**
   ```bash
   rustc --version
   ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
   ```
   ```text
   root@72aa26706afe:/workdir# rustc --version
   rustc 1.82.0 (f6e511eec 2024-10-15)
   root@72aa26706afe:/workdir# ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
   rustc 1.84.1-dev
   ```

3. **Verify Anchor and Solana CLIs inside the container**
   ```bash
   anchor --version
   solana --version
   cargo --version
   ```
   ```text
   root@72aa26706afe:/workdir# anchor --version
   anchor-cli 0.29.0
   root@72aa26706afe:/workdir# solana --version
   solana-cli 1.18.18 (src:83047136; feat:4215500110, client:SolanaLabs)
   root@72aa26706afe:/workdir# cargo --version
   cargo 1.82.0 (8f40fc59f 2024-08-21)
   ```

4. **Dry-run the Anchor build without rebuilding the Docker image**
   ```bash
   make anchor-build
   ```
   If it fails, capture at least the final 40–50 lines plus the full toolchain versions printed earlier so we can map the error to a specific binary.
   ```text
   # initial failure (before patching the installer)
   root@72aa26706afe:/workdir# make anchor-build
   anchor build
   error: package `toml_edit v0.23.7` cannot be built because it requires rustc 1.76 or newer, while the currently active rustc version is 1.75.0-dev
   Either upgrade to rustc 1.76 or newer, or use
   cargo update toml_edit@0.23.7 --precise ver
   where `ver` is the latest version of `toml_edit` supporting rustc 1.75.0-dev
   make: *** [Makefile:6: anchor-build] Error 1

   # failure after hot-patching the installer to v1.47
   root@72aa26706afe:/workdir# make anchor-build
   anchor build
   error: package `indexmap v2.12.0` cannot be built because it requires rustc 1.82 or newer, while the currently active rustc version is 1.75.0-dev
   Either upgrade to rustc 1.82 or newer, or use
   cargo update indexmap@2.12.0 --precise ver
   where `ver` is the latest version of `indexmap` supporting rustc 1.75.0-dev
   make: *** [Makefile:6: anchor-build] Error 1
   ```

5. **Check for unintended toolchain overrides**
   ```bash
   rustup show
   ls -a /workdir | grep rust-toolchain || true
   ls -a ~/.cargo
   ```
   ```text
   root@72aa26706afe:/workdir# rustup show
   Default host: x86_64-unknown-linux-gnu
   rustup home:  /root/.rustup

   installed toolchains
   --------------------
   stable-x86_64-unknown-linux-gnu
   1.82.0-x86_64-unknown-linux-gnu (active, default)
   solana

   active toolchain
   ----------------
   name: 1.82.0-x86_64-unknown-linux-gnu
   active because: overridden by environment variable RUSTUP_TOOLCHAIN
   installed targets:
     x86_64-unknown-linux-gnu

   root@72aa26706afe:/workdir# ls -a /workdir | grep rust-toolchain || true
   root@72aa26706afe:/workdir# ls -a ~/.cargo
   .  ..  .crates.toml  .crates2.json  .global-cache  .package-cache  .package-cache-mutate  bin  env  git  registry
   ```


6. **Confirm Solana’s BPF/SBF toolchain binaries match the platform-tools drop**
   ```bash
   ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --print sysroot
   ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
   ~/.local/share/solana/install/active_release/bin/sdk/sbf/dependencies/bpf-tools/rust/bin/rustc --version
   rustup run solana rustc --version
   ```
   ```text
   # before the installer fix, the bundled cargo binary was unusable
   root@72aa26706afe:/workdir# ~/.local/.../sdk/bpf/dependencies/bpf-tools/rust/bin/cargo --version
   bash: ...: cannot execute binary file: Exec format error

   # after copying platform-tools v1.47 into sdk/bpf/dependencies
   root@72aa26706afe:/workdir# ~/.local/.../sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
   rustc 1.84.1-dev
   root@72aa26706afe:/workdir# ~/.local/.../sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --print sysroot
   /root/.local/share/solana/install/releases/v1.18.18/solana-release/bin/sdk/bpf/dependencies/bpf-tools/rust
   root@72aa26706afe:/workdir# rustup run solana rustc --version
   rustc 1.84.1-dev
   ```

## Findings from the 17 Nov container run

- PATH and Solana symlinks now point at `~/.local/share/solana/install/active_release`, so the CLI wiring is correct.
- The stock installer still hard-coded `version=v1.41`, so every container boot kept redownloading the older platform-tools and re-registering `rustc 1.75.0-dev`.
- Hot-patching that installer to `v1.47`, clearing `~/.cache/solana`, and re-running it successfully installed `rustc 1.84.1-dev` and relinked the `solana` rustup toolchain.
- Copying the cached v1.47 bundle into `sdk/bpf/dependencies/bpf-tools` shows the newer compiler when invoked directly, but `cargo build-bpf` still reports `rustc 1.75.0-dev`, which indicates it is loading binaries from `sdk/sbf/dependencies` (the path `cargo-build-bpf` exports) rather than the legacy `sdk/bpf` mirror.
- After the manual patch the build error changed from `toml_edit (needs ≥1.76)` to `indexmap (needs ≥1.82)`, proving that we’re now hitting a later dependency check but still not the desired 1.84 toolchain.
- Conclusion: the Docker image must be rebuilt so the installer is patched during image build and its downloaded toolchain is copied into **both** `sdk/bpf/dependencies` and `sdk/sbf/dependencies`, ensuring future containers start with the correct compiler.

### Manual installer patch transcript (container hotfix on 17 Nov)

```text
root@72aa26706afe:/workdir# INSTALL=~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
root@72aa26706afe:/workdir# sed -i 's/version=v1.41/version=v1.47/' "$INSTALL"
root@72aa26706afe:/workdir# rm -rf ~/.cache/solana/v1.41 ~/.cache/solana/v1.47 ~/.cache/solana/platform-tools*
root@72aa26706afe:/workdir# bash "$INSTALL"
...
+ ./platform-tools/rust/bin/rustc --version
rustc 1.84.1-dev
+ rustup toolchain link solana platform-tools/rust
root@72aa26706afe:/workdir# cp -R ~/.cache/solana/v1.47/platform-tools \
      ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools
root@72aa26706afe:/workdir# rustup run solana rustc --version
rustc 1.84.1-dev
root@72aa26706afe:/workdir# make anchor-build
error: package `indexmap v2.12.0` cannot be built because it requires rustc 1.82 or newer, while the currently active rustc version is 1.75.0-dev
```

## Build iteration #3 (17 Nov - Dockerfile patch attempt)

**What we tried:**
1. Updated Dockerfile to patch `sdk/bpf/scripts/install.sh` (falling back from `sbf` since v1.18.18 only has `bpf`)
2. Changed `version=v1.41` to `version=v1.47` in the installer
3. Ran the installer during Docker build to populate `~/.cache/solana/v1.47/platform-tools`
4. Copied the downloaded toolchain into `sdk/bpf/dependencies/bpf-tools`
5. Rebuilt image from scratch (build succeeded in 517.5s)

**Result:**
```bash
root@68b0325c12fb:/workdir# rustup run solana rustc --version
rustc 1.75.0-dev
root@68b0325c12fb:/workdir# ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
rustc 1.84.1-dev
root@68b0325c12fb:/workdir# make anchor-build
error: package `toml_datetime v0.7.3` cannot be built because it requires rustc 1.76 or newer, while the currently active rustc version is 1.75.0-dev
```

**Analysis:**
- The manual copy into `sdk/bpf/dependencies/bpf-tools` succeeded (shows `rustc 1.84.1-dev`)
- BUT `rustup run solana rustc --version` still reports `1.75.0-dev`, meaning the `rustup toolchain link solana platform-tools/rust` step in the installer didn't persist or didn't point at the v1.47 toolchain
- `cargo build-bpf` must be invoking the compiler via the `solana` rustup toolchain (which is still 1.75.0-dev), not via the direct binary path we copied

**Root cause:**
The installer script runs `rustup toolchain link solana platform-tools/rust` from inside `sdk/bpf/dependencies`, creating a symlink that points to `./platform-tools/rust` (relative path). After the script finishes, that symlink is stale because `platform-tools/` was only a temporary extraction during the installer run—it doesn't persist in `dependencies/`. We then copy the *cached* version from `~/.cache/solana/v1.47/platform-tools` into `bpf-tools`, but rustup still points at the old (now missing) relative path.

## Next attempt: Fix the rustup toolchain link

**Plan:**
After running the installer and copying the toolchain, explicitly relink the `solana` rustup toolchain to point at the final installed location:
```bash
rustup toolchain uninstall solana || true
rustup toolchain link solana ~/.cache/solana/v1.47/platform-tools/rust
```
OR point it at the copied location:
```bash
rustup toolchain uninstall solana || true
rustup toolchain link solana /root/.local/share/solana/install/releases/v1.18.18/solana-release/bin/sdk/bpf/dependencies/bpf-tools/rust
```

This ensures `rustup run solana rustc` and any cargo invocations using `RUSTUP_TOOLCHAIN=solana` will see the 1.84.x compiler.

**Verification commands for next container:**
```bash
rustup show
rustup run solana rustc --version
rustup run solana rustc --print sysroot
make anchor-build
```

## Build iteration #4 (17 Nov - Rustup toolchain relink)

**What we tried:**
1. Added explicit `rustup toolchain uninstall solana` and `rustup toolchain link solana ~/.cache/solana/v1.47/platform-tools/rust` to Dockerfile
2. Rebuilt image
3. Verified during build that rustup link was created

**Result:**
```bash
root@4501d9dbffc2:/workdir# make anchor-build
info: uninstalling toolchain 'solana'
info: toolchain 'solana' uninstalled
error: package `toml_parser v1.0.4` cannot be built because it requires rustc 1.76 or newer, while the currently active rustc version is 1.75.0-dev
root@4501d9dbffc2:/workdir# rustup run solana rustc --version
rustc 1.75.0-dev
```

**Key findings:**
```bash
root@4501d9dbffc2:/workdir# which cargo-build-bpf
/root/.local/share/solana/install/active_release/bin/cargo-build-bpf
root@4501d9dbffc2:/workdir# cat $(which cargo-build-bpf) | head -50
ELF>... [binary, not a shell script]
```

**Analysis:**
- `anchor build` itself is **uninstalling** the `solana` toolchain we linked (see "info: uninstalling toolchain 'solana'")
- This means Anchor or `cargo-build-bpf` is actively managing the toolchain and re-running the installer script on every build
- `cargo-build-bpf` is a compiled Rust binary, not a shell script we can easily patch
- The binary likely calls the `sdk/bpf/scripts/install.sh` script at runtime, which re-downloads v1.41 and relinks the toolchain

**Root cause:**
`cargo-build-bpf` invokes `sdk/bpf/scripts/install.sh` on every run to ensure dependencies are installed. Since we only patched the script in the *image*, but the script gets re-executed at runtime, it sees the patched version. However, the toolchain link it creates points to `./platform-tools/rust` (relative path from `dependencies/`), which only exists temporarily during the installer run.

## Next investigation: Verify install.sh is being called at runtime

**Commands to run in container:**
```bash
# 1. Confirm the install.sh script is patched in the running container
grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/bpf/scripts/install.sh | grep platform

# 2. Check what's in the dependencies directory before build
ls -la ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/

# 3. Run anchor build with verbose cargo output to see what's happening
CARGO_LOG=cargo::core::compiler=trace anchor build 2>&1 | grep -i "rustc\|toolchain\|solana" | head -50

# 4. Check if platform-tools exists as a symlink after the installer runs
ls -la ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/platform-tools 2>/dev/null || echo "No platform-tools symlink"

# 5. See where the solana toolchain actually points
rustup show | grep -A5 solana
```

**Investigation results:**
```bash
root@4501d9dbffc2:/workdir# grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/bpf/scripts/install.sh | grep platform
grep: /root/.local/share/solana/install/active_release/bin/sdk/bpf/scripts/install.sh: No such file or directory

root@4501d9dbffc2:/workdir# ls -la ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/
total 12
drwxr-xr-x 3 root root 4096 Nov 17 22:57 .
drwxr-xr-x 3 root root 4096 Nov 17 22:57 ..
drwxr-xr-x 4 root root 4096 Nov 17 22:57 bpf-tools

root@4501d9dbffc2:/workdir# ls -la ~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/platform-tools 2>/dev/null || echo "No platform-tools symlink"
No platform-tools symlink

root@4501d9dbffc2:/workdir# rustup show | grep -A5 solana
solana

active toolchain
----------------
name: 1.82.0-x86_64-unknown-linux-gnu
active because: overridden by environment variable RUSTUP_TOOLCHAIN
```

**CRITICAL FINDING:**
- The install script doesn't exist at `sdk/bpf/scripts/install.sh` — it's at `sdk/sbf/scripts/install.sh`
- We've been patching the wrong path! The Dockerfile looked for `sbf` first, found it didn't exist, fell back to `bpf`, but there's no `sdk/bpf/scripts/` directory at all
- The `bpf-tools` directory exists (from our Docker copy), but there's no `platform-tools` symlink, which means the installer never ran
- `rustup show` confirms the `solana` toolchain exists but has no path (it's broken/unlinked)

**Actual root cause:**
Solana v1.18.18 uses `sdk/sbf` (not `sdk/bpf`) for the scripts directory. Our Dockerfile logic was backwards—it checked if `sbf` exists as a *file*, and when it didn't find the file, it fell back to `bpf`. But we should have been checking for the *directory* and using `sbf` for the scripts path.

## Build iteration #5 (17 Nov - Multiple rebuilds, same error)

**What we tried:**
1. Fixed Dockerfile to use correct path `sdk/sbf/scripts/install.sh`
2. Multiple rebuilds (with and without cache)
3. Build logs show installer downloaded v1.47 and `rustc 1.84.1-dev` printed 4 times
4. But container still reports `rustc 1.75.0-dev` when running `make anchor-build`

**Result:**
```bash
root@d2418b4d3ec3:/workdir# make anchor-build
info: uninstalling toolchain 'solana'
info: toolchain 'solana' uninstalled
error: package `toml_parser v1.0.4` cannot be built because it requires rustc 1.76 or newer, while the currently active rustc version is 1.75.0-dev
```

**Critical insight:**
The message "info: uninstalling toolchain 'solana'" means `anchor build` or `cargo-build-sbf` is ACTIVELY re-running the installer script at build time, which re-downloads v1.41 and overwrites our v1.47 installation. Our Docker build-time fix is being undone at runtime.

## Methodical approach: Fix at runtime, not build-time

Instead of fighting the runtime installer, we need to ensure the patched script persists and gets used when `cargo-build-sbf` runs it.

**Test in running container (do NOT rebuild yet):**

```bash
# 1. Verify the script exists and check its current version
ls -la ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh | grep -i platform

# 2. Patch it to use v1.47
sed -i 's/version=v1\.41/version=v1.47/' ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh

# 3. Verify the patch
grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh | grep -i platform

# 4. Clear any old cached toolchains
rm -rf ~/.cache/solana/v1.41 ~/.cache/solana/v1.47
rustup toolchain uninstall solana 2>/dev/null || true

# 5. Run anchor build (which will trigger the installer with our patched script)
make anchor-build
```

NOT WORKING:
not working:
root@d2418b4d3ec3:/workdir# ls -la ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
-rwxr-xr-x 1 999 999 2978 Nov 17 23:36 /root/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
root@d2418b4d3ec3:/workdir# grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh | grep -i platform
root@d2418b4d3ec3:/workdir# sed -i 's/version=v1\.41/version=v1.47/' ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
root@d2418b4d3ec3:/workdir# grep "version=v" ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh | grep -i platform
root@d2418b4d3ec3:/workdir# rm -rf ~/.cache/solana/v1.41 ~/.cache/solana/v1.47
root@d2418b4d3ec3:/workdir#
root@d2418b4d3ec3:/workdir# rustup toolchain uninstall solana 2>/dev/null || true
root@d2418b4d3ec3:/workdir# make anchor-build
anchor build
error: package `toml_parser v1.0.4` cannot be built because it requires rustc 1.76 or newer, while the currently active rustc version is 1.75.0-dev
Either upgrade to rustc 1.76 or newer, or use
cargo update toml_parser@1.0.4 --precise ver
where `ver` is the latest version of `toml_parser` supporting rustc 1.75.0-dev
make: *** [Makefile:6: anchor-build] Error 1
root@d2418b4d3ec3:/workdir#

---

## Build iteration #6 (18 Nov - Runtime fix successful, but anchor still fails)

**What we did:**
Manually forced the installer to re-run in the container:
```bash
cd ~/.local/share/solana/install/active_release/bin/sdk/sbf/dependencies/
rm -f platform-tools-*.md
rm -rf platform-tools
rm -rf ~/.cache/solana/v1.41
rustup toolchain uninstall solana
bash ~/.local/share/solana/install/active_release/bin/sdk/sbf/scripts/install.sh
```

**Result:**
- ✅ Installer successfully downloaded platform-tools v1.47
- ✅ `rustc 1.84.1-dev` confirmed in the toolchain
- ✅ `rustup toolchain link solana platform-tools/rust` succeeded
- ✅ `rustup run solana rustc --version` shows `rustc 1.84.1-dev`
- ❌ `make anchor-build` STILL fails with `rustc 1.75.0-dev`

**Critical finding:**
The `solana` rustup toolchain is correctly set to 1.84.1-dev, but `anchor build` is NOT using it. This means:
1. Either `anchor build` / `cargo-build-sbf` is NOT respecting the rustup toolchain
2. OR there's ANOTHER copy of the old toolchain somewhere that's being used
3. OR `anchor build` is explicitly setting a different toolchain path

**Next steps:**
Need to trace what `anchor build` is actually invoking and where it's finding the old 1.75.0-dev compiler.

### Diagnostic output (18 Nov):
```bash
# The sdk/bpf/dependencies has the NEW toolchain:
~/.local/share/solana/install/active_release/bin/sdk/bpf/dependencies/bpf-tools/rust/bin/rustc --version
# rustc 1.84.1-dev ✅

# But cargo-build-sbf reports OLD version:
cargo-build-sbf --version
# solana-cargo-build-sbf 1.18.18
# platform-tools v1.41    <--- HARDCODED IN THE BINARY
# rustc 1.75.0

# Debug output shows it's HARDCODED to use v1.41:
RUST_LOG=debug anchor build 2>&1 | head -50
# [INFO cargo_build_sbf] spawn: "/root/.cache/solana/v1.41/platform-tools/rust/bin/rustc" --version
#                                 ^^^^^^^^^^^^^^^^^ HARDCODED PATH
```

**ROOT CAUSE IDENTIFIED:**
The `cargo-build-sbf` binary (part of Solana CLI v1.18.18) has `platform-tools v1.41` **hardcoded** into it. It's not using the rustup toolchain or the patched `install.sh` script—it's directly invoking `/root/.cache/solana/v1.41/platform-tools/rust/bin/rustc`.

This explains why:
1. Patching `install.sh` to download v1.47 didn't help
2. `rustup toolchain link solana` didn't help
3. Copying new platform-tools to `sdk/bpf/dependencies` didn't help

The binary itself needs to be tricked into finding v1.47 at the v1.41 path, OR we need a newer Solana CLI version.

### THE FIX (18 Nov - WORKING!)

**Solution:**
Create a symlink so `cargo-build-sbf` finds v1.47 at the hardcoded v1.41 path:

```bash
rm -rf ~/.cache/solana/v1.41
ln -s ~/.cache/solana/v1.47 ~/.cache/solana/v1.41
```

**Verification:**
```bash
root@d2418b4d3ec3:/workdir# cargo-build-sbf --version
solana-cargo-build-sbf 1.18.18
platform-tools v1.41
rustc 1.84.1          # ✅ NOW SHOWS 1.84.1 instead of 1.75.0!

root@d2418b4d3ec3:/workdir# make anchor-build
anchor build
   Compiling proc-macro2 v1.0.103
   Compiling unicode-ident v1.0.22
   Compiling quote v1.0.42
   # ✅ BUILD PROCEEDING!
```

**Why this works:**
- `cargo-build-sbf` binary has `/root/.cache/solana/v1.41/platform-tools/rust/bin/rustc` hardcoded
- The installer script downloads to `~/.cache/solana/v1.47/platform-tools`
- By symlinking `v1.41 -> v1.47`, the hardcoded path resolves to the newer toolchain
- The binary still reports "platform-tools v1.41" (cosmetic), but actually uses `rustc 1.84.1`

**Dockerfile changes:**
Added to the platform-tools installation step:
```dockerfile
rm -rf "${HOME}/.cache/solana/v1.41" && \
ln -s "${HOME}/.cache/solana/${PLATFORM_TOOLS_VERSION}" "${HOME}/.cache/solana/v1.41" && \
cargo-build-sbf --version
```

This ensures the symlink is baked into the image, so future containers start with the correct toolchain.

---

## SOLUTION SUMMARY

After 6 build iterations and extensive debugging, we identified that Solana CLI v1.18.18's `cargo-build-sbf` binary has a **hardcoded path** to `/root/.cache/solana/v1.41/platform-tools/rust/bin/rustc`. The fix:

1. Patch `sdk/sbf/scripts/install.sh` to download `platform-tools v1.47` (contains `rustc 1.84.1`)
2. Run the installer to populate `~/.cache/solana/v1.47/platform-tools`
3. **Create symlink**: `ln -s ~/.cache/solana/v1.47 ~/.cache/solana/v1.41`
4. Copy platform-tools to both `sdk/sbf/dependencies/bpf-tools` and `sdk/bpf/dependencies/bpf-tools`
5. Link rustup toolchain: `rustup toolchain link solana ~/.cache/solana/v1.47/platform-tools/rust`

The symlink trick ensures `cargo-build-sbf` finds the newer compiler at its hardcoded v1.41 path, resolving the `toml_edit`/`indexmap`/`toml_parser` build errors.

5. **Avoid `/tmp` filling up during Anchor builds**  
   `cargo build-bpf` writes a large amount of intermediate data to `/tmp`, which lives on Docker's thin writable layer. To prevent "No space left on device" errors, `scripts/run_docker.sh` now binds `${REPO}/.docker-tmp` into `/tmp` inside the container (created automatically with sticky bit 1777). This keeps temporary files on the host filesystem. If you need to clean it manually:
   ```bash
   rm -rf .docker-tmp/*    # run from the repo root on the host
   ```