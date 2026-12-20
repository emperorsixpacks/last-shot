// chain-client and web3.js expect a global Buffer. Import this module before either.
import { Buffer } from "buffer";

const g = globalThis as { Buffer?: typeof Buffer };
if (typeof g.Buffer === "undefined") g.Buffer = Buffer;

export {};
