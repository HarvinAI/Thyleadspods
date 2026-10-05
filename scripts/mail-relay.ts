import fs from "fs";
import { startRelay } from "../src/lib/mail-relay/server";
import { dbLookup } from "../src/lib/mail-relay/lookup";

/**
 * The relay as its own process.
 *
 * Deliberately not part of the web app. The web tier sits behind an HTTP load balancer
 * that has no way to pass raw SMTP or IMAP through, and the relay must hold long-lived
 * connections — IMAP IDLE in particular — which is the opposite of what a request-scoped
 * server is built for. It runs alongside the worker instead, where nothing recycles it
 * between requests.
 */

const keyPath = (process.env.MAIL_RELAY_TLS_KEY_FILE || "").trim();
const certPath = (process.env.MAIL_RELAY_TLS_CERT_FILE || "").trim();
if (!keyPath || !certPath) {
  console.error("MAIL_RELAY_TLS_KEY_FILE and MAIL_RELAY_TLS_CERT_FILE are required — the sending platform verifies our certificate");
  process.exit(1);
}
if (!(process.env.MAIL_RELAY_KEY || "").trim()) {
  console.error("MAIL_RELAY_KEY is required — it is what the stored grants are sealed with");
  process.exit(1);
}

const relay = startRelay({
  lookup: dbLookup,
  tlsKey: fs.readFileSync(keyPath, "utf8"),
  tlsCert: fs.readFileSync(certPath, "utf8"),
  log: (m) => console.log(`[mail-relay] ${new Date().toISOString()} ${m}`),
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    console.log(`[mail-relay] ${sig} — closing listeners`);
    relay.close().then(() => process.exit(0));
  });
}
