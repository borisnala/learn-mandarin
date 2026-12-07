// Prints a new VAPID private key (JWK) for Web Push. Pipe it straight into the secret, never to the screen:
//   node scripts/vapid_key.js | npx wrangler secret put VAPID_JWK
const { generateKeyPairSync } = require("crypto");
process.stdout.write(JSON.stringify(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" })));
