import { readFile } from "node:fs/promises";

import {
  MainnetReleaseError,
  parseMainnetRelease,
  publicMainnetRelease,
} from "./mainnet-release.js";

async function verify() {
  const file = process.argv[2];
  const value = file
    ? await readFile(file, "utf8")
    : process.env.STELLOC_MAINNET_RELEASE_JSON;
  if (!value)
    throw new Error(
      "Provide a record file or the STELLOC_MAINNET_RELEASE_JSON secret",
    );
  const release = parseMainnetRelease(value);
  console.log(JSON.stringify(publicMainnetRelease(value), null, 2));
  if (release.status !== "APPROVED_FOR_MAINNET") {
    console.error("Mainnet decision: NO-GO");
    process.exitCode = 2;
  } else console.log("Mainnet decision: APPROVED_FOR_MAINNET");
}

verify().catch((error: unknown) => {
  if (error instanceof MainnetReleaseError)
    console.error(
      JSON.stringify({ error: error.message, issues: error.issues }, null, 2),
    );
  else console.error(error);
  process.exitCode = 1;
});
