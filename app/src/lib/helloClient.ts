import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";

import idl from "./idl/hello_dapp.json";

type HelloDappIdl = typeof idl;

const PROGRAM_ID = new PublicKey(idl.metadata.address);

export const helloDappIdl = idl as HelloDappIdl;
export const helloDappProgramId = PROGRAM_ID;

export function getHelloProgram(provider: AnchorProvider) {
  return new Program<HelloDappIdl>(helloDappIdl, helloDappProgramId, provider);
}

export async function sayHello(provider: AnchorProvider) {
  const program = getHelloProgram(provider);
  return program.methods.sayHello().rpc();
}
