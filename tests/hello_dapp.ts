import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

import { HelloDapp } from "../target/types/hello_dapp";
import idl from "../target/idl/hello_dapp.json";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe("hello_dapp", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  // Get program ID from keypair
  const keypairPath = join(__dirname, "../target/deploy/hello_dapp-keypair.json");
  const keypairBytes = JSON.parse(readFileSync(keypairPath, "utf8"));
  const programKeypair = anchor.web3.Keypair.fromSecretKey(Uint8Array.from(keypairBytes));
  const programId = programKeypair.publicKey;

  const program = new Program<HelloDapp>(idl as anchor.Idl, programId, provider);

  it("says hello", async () => {
    const signature = await program.methods.sayHello().rpc();
    console.log("Transaction signature", signature);
  });
});
