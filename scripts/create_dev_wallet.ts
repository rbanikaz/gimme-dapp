import { readFileSync, existsSync, mkdirSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import { homedir } from "os";

import {
  Cluster,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  clusterApiUrl,
} from "@solana/web3.js";
import bs58 from "bs58";
import yargs from "yargs";
import { hideBin } from "yargs/helpers";

const DEFAULT_OUT = resolve(
  homedir(),
  ".config",
  "solana",
  "hello-sol-dapp-world.json"
);

type ClusterOption = Cluster | "localnet";

const argv = await yargs(hideBin(process.argv))
  .option("out", {
    type: "string",
    describe: "Path to write the generated keypair JSON",
    default: DEFAULT_OUT,
  })
  .option("cluster", {
    type: "string",
    choices: ["devnet", "mainnet-beta", "localnet"],
    default: "devnet",
    describe: "Target Solana cluster for optional airdrop",
  })
  .option("endpoint", {
    type: "string",
    describe: "Override RPC endpoint (defaults to cluster URL)",
  })
  .option("airdrop", {
    type: "boolean",
    default: false,
    describe: "Request an airdrop after creating the wallet",
  })
  .option("sol", {
    type: "number",
    default: 1,
    describe: "Amount of SOL (in SOL units) to request when airdropping",
  })
  .option("force", {
    type: "boolean",
    default: false,
    describe: "Overwrite existing keypair instead of reusing it",
  })
  .option("verbose", {
    type: "boolean",
    default: false,
    describe: "Print additional details (e.g. reuse messages)",
  })
  .help()
  .parseAsync();

const outPath = resolve(argv.out as string);
mkdirSync(dirname(outPath), { recursive: true });

let keypair: Keypair;
const overwrite = Boolean(argv.force);

if (existsSync(outPath) && !overwrite) {
  const fileContent = readFileSync(outPath, "utf-8").trim();
  let secretKey: Uint8Array;
  let needsConversion = false;
  
  // Try parsing as JSON array first (Anchor's expected format)
  try {
    const parsed = JSON.parse(fileContent);
    if (Array.isArray(parsed)) {
      // Correct format - JSON array (Anchor expects this)
      secretKey = new Uint8Array(parsed);
      if (argv.verbose) {
        console.log(`\nExisting keypair detected at ${outPath}, reusing it.`);
      }
    } else {
      throw new Error("Not an array");
    }
  } catch {
    // If not JSON, assume it's Base58-encoded string (needs conversion to JSON array)
    secretKey = new Uint8Array(bs58.decode(fileContent));
    needsConversion = true;
    if (argv.verbose) {
      console.log(`\nConverting existing keypair from Base58 to JSON array format...`);
    }
  }
  
  keypair = Keypair.fromSecretKey(secretKey);
  
  // Convert Base58 format to JSON array if needed (Anchor expects JSON array)
  if (needsConversion) {
    writeFileSync(outPath, JSON.stringify(Array.from(keypair.secretKey)));
    console.log(`Converted keypair to JSON array format at: ${outPath}`);
  }
} else {
  keypair = Keypair.generate();
  // Save as JSON array (Anchor expects this format, same as solana-keygen creates)
  writeFileSync(outPath, JSON.stringify(Array.from(keypair.secretKey)));
  console.log(
    `\n${overwrite ? "Overwrote" : "Saved new"} keypair to: ${outPath}`
  );
}

console.log(`Public key: ${keypair.publicKey.toBase58()}`);

if (argv.airdrop) {
  const cluster = argv.cluster as ClusterOption;
  if (cluster === "mainnet-beta") {
    console.warn("\nAirdrops are not supported on mainnet-beta.");
  } else {
    const endpoint = (argv.endpoint as string | undefined) ??
      (cluster === "localnet"
        ? "http://127.0.0.1:8899"
        : clusterApiUrl(cluster as Cluster));

    const connection = new Connection(endpoint, "confirmed");
    const lamports = Math.round(((argv.sol as number) || 0) * LAMPORTS_PER_SOL);
    if (lamports <= 0) {
      console.warn("\nSkipping airdrop: requested SOL amount must be > 0");
    } else {
      console.log(`\nRequesting airdrop of ${(lamports / LAMPORTS_PER_SOL).toFixed(2)} SOL...`);
      const maxPerRequest = 2 * LAMPORTS_PER_SOL;
      let remaining = lamports;
      const signatures: string[] = [];

      while (remaining > 0) {
        const amount = Math.min(remaining, maxPerRequest);
        let attempt = 0;
        const maxAttempts = 3;
        let success = false;

        while (attempt < maxAttempts && !success) {
          attempt += 1;
          try {
            const signature = await connection.requestAirdrop(
              keypair.publicKey,
              amount
            );
            const latestBlockhash = await connection.getLatestBlockhash();
            await connection.confirmTransaction(
              {
                signature,
                ...latestBlockhash,
              },
              "confirmed"
            );
            console.log(
              `Airdrop ${(amount / LAMPORTS_PER_SOL).toFixed(
                2
              )} SOL succeeded (signature: ${signature})`
            );
            signatures.push(signature);
            success = true;
          } catch (err) {
            const message =
              err instanceof Error ? err.message : JSON.stringify(err);
            if (attempt < maxAttempts) {
              console.warn(
                `Airdrop ${(amount / LAMPORTS_PER_SOL).toFixed(
                  2
                )} SOL failed (attempt ${attempt}/${maxAttempts}): ${message}. Retrying...`
              );
              await new Promise((resolveDelay) =>
                setTimeout(resolveDelay, 2_000 * attempt)
              );
            } else {
              console.error(
                `Airdrop ${(amount / LAMPORTS_PER_SOL).toFixed(
                  2
                )} SOL failed after ${maxAttempts} attempts: ${message}`
              );
              throw err;
            }
          }
        }

        remaining -= amount;
      }

      if (signatures.length === 0) {
        console.warn(
          "Airdrop did not complete; wallet created without additional SOL."
        );
      }
    }
  }
}

console.log("\nDone.");
