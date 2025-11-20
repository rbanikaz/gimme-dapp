import { statSync } from "fs";
import { readFile } from "fs/promises";
import { execSync } from "child_process";
import { join, resolve } from "path";
import { homedir } from "os";

import Bundlr from "@bundlr-network/client";
import BigNumber from "bignumber.js";
import dotenv from "dotenv";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";

dotenv.config();

async function collectFilesSize(dir: string): Promise<number> {
  const { readdir } = await import("fs/promises");
  const entries = await readdir(dir, { withFileTypes: true });
  let size = 0;
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      size += await collectFilesSize(fullPath);
    } else if (entry.isFile()) {
      size += statSync(fullPath).size;
    }
  }
  return size;
}

const DEFAULT_KEYPAIR = resolve(
  homedir(),
  ".config",
  "solana",
  "hello-sol-dapp-world.json"
);

const argv = await yargs(hideBin(process.argv))
  .option("dir", {
    type: "string",
    default: "app/dist",
    describe: "Directory of static assets to upload",
  })
  .option("build", {
    type: "boolean",
    default: false,
    describe: "Run app build before uploading",
  })
  .option("node", {
    type: "string",
    default: process.env.BUNDLR_NODE ?? "https://node1.bundlr.network",
    describe: "Bundlr node URL",
  })
  .option("currency", {
    type: "string",
    default: process.env.BUNDLR_CURRENCY ?? "solana",
    describe: "Bundlr settlement currency",
  })
  .option("keypair", {
    type: "string",
    default: process.env.BUNDLR_KEYPAIR ?? DEFAULT_KEYPAIR,
    describe: "Path to Solana keypair JSON for Bundlr funding",
  })
  .option("provider", {
    type: "string",
    default: process.env.BUNDLR_PROVIDER_URL ?? "https://api.devnet.solana.com",
    describe: "Solana RPC endpoint for Bundlr signature provider",
  })
  .option("dry-run", {
    type: "boolean",
    default: false,
    describe: "Estimate cost without uploading",
  })
  .help()
  .parseAsync();

if (argv.build) {
  console.log("Running Vite build before upload...");
  execSync("npm run app:build", { stdio: "inherit" });
}

const assetsDir = resolve(argv.dir as string);
const stats = statSync(assetsDir, { throwIfNoEntry: false });
if (!stats || !stats.isDirectory()) {
  throw new Error(`Assets directory not found: ${assetsDir}`);
}

const keypairBytes = Uint8Array.from(JSON.parse(await readFile(argv.keypair as string, "utf-8")));

const bundlr = new Bundlr(argv.node as string, argv.currency as string, keypairBytes, {
  providerUrl: argv.provider as string,
});

const totalSize = await collectFilesSize(assetsDir);
console.log(`Total upload size: ${(totalSize / 1024).toFixed(2)} KB`);

const price = await bundlr.getPrice(totalSize);
console.log(`Estimated cost: ${bundlr.utils.unitConverter(price).toString()} ${argv.currency}`);

if (argv["dry-run"]) {
  console.log("Dry run enabled; skipping upload.");
  process.exit(0);
}

const balance = await bundlr.getLoadedBalance();
if (balance.lt(price)) {
  const toFund = price.multipliedBy(1.1);
  console.log(
    `Funding Bundlr balance with ${bundlr.utils.unitConverter(toFund).toString()} ${argv.currency}...`
  );
  const fundResponse = await bundlr.fund(toFund.integerValue(BigNumber.ROUND_CEIL));
  console.log(`Funded: ${JSON.stringify(fundResponse)}`);
}

console.log("Uploading folder to Bundlr...");
const manifest = await bundlr.uploadFolder(assetsDir, {
  indexFile: "index.html",
  batchSize: 50,
});

console.log("Upload complete!");
console.log(`Manifest ID: ${manifest.id}`);
console.log(`Gateway URL: https://arweave.net/${manifest.id}`);
