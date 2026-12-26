import { unzipSync } from "fflate";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
const zip = process.argv[2]
  ? readFileSync(process.argv[2])
  : new Uint8Array(
      await (
        await fetch(
          "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip",
        )
      ).arrayBuffer(),
    );
if (
  createHash("sha256").update(zip).digest("hex") !==
  "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
)
  throw Error("Unexpected dataset version");
const files = unzipSync(zip);
mkdirSync("data", { recursive: true });
for (const name of [
  "restaurants.json",
  "dishes.json",
  "intents.json",
  "README.md",
])
  writeFileSync("data/" + name, files["twiggy_genie_v1/" + name]);
