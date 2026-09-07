import net from "net";
import tls from "tls";
import { PROVIDERS, type MailProvider } from "./providers";
import { accessTokenFor } from "./tokens";
import { secretMatches } from "./secrets";

/**
 * The credential translator.
 *
 * The sending platform cannot hold an OAuth token — its API rejects the field outright —
 * but it will talk to any SMTP and IMAP host we name. So we become that host. The platform
 * connects with a per-mailbox secret we invented, and we swap it for a live access token
 * and speak XOAUTH2 to the real provider on its behalf.
 *
 * Deliberately NOT a mail server. Once the login is done there is nothing useful we could
 * add by parsing the rest of the session, and a great deal we could break: IMAP in
 * particular is a large protocol with literals, IDLE and server-specific extensions. So
 * this intercepts exactly one exchange — authentication — and then pipes bytes in both
 * directions untouched. Everything the platform relies on (warmup, bounce handling, reply
 * detection) keeps working because it is still talking to the provider, through us.
 */

export type MailboxLookup = (username: string) => Promise<{
  id: string;
  provider: MailProvider;
  sealedRefreshToken: string;
  relaySecret: string;
  upstreamEmail: string;
} | null>;

export type RelayOptions = {
  lookup: MailboxLookup;
  /** TLS identity this relay presents. The platform verifies it, so it must be real. */
  tlsKey?: string;
  tlsCert?: string;
  smtpPort?: number;
  imapPort?: number;
  host?: string;
  log?: (msg: string) => void;
};

const CRLF = "\r\n";

function xoauth2(user: string, token: string): string {
  return Buffer.from(`user=${user}\x01auth=Bearer ${token}\x01\x01`, "utf8").toString("base64");
}

/**
 * Read one line at a time off a socket.
 *
 * Sockets deliver bytes, not lines: a single read can hold three commands or half of one.
 * Every protocol bug in a proxy like this starts with assuming otherwise.
 */
function lineReader(sock: NodeJS.ReadableStream) {
  let buf = "";
  const waiters: Array<(line: string) => void> = [];
  const queue: string[] = [];
  const onData = (d: Buffer | string) => {
    buf += d.toString("binary");
    let i;
    while ((i = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      const w = waiters.shift();
      if (w) w(line);
      else queue.push(line);
    }
  };
  sock.on("data", onData);
  return {
    next(): Promise<string> {
      const q = queue.shift();
      if (q !== undefined) return Promise.resolve(q);
      return new Promise((res) => waiters.push(res));
    },
    /** Whatever has arrived but not been consumed — handed to the pipe so nothing is lost. */
    rest(): string {
      const r = buf;
      buf = "";
      return r;
    },
    stop() {
      sock.off("data", onData);
    },
  };
}

/** Pipe both directions and tear down together, so neither side is left half-open. */
function join(a: net.Socket, b: net.Socket, carryToB: string, carryToA: string) {
  if (carryToB) b.write(Buffer.from(carryToB, "binary"));
  if (carryToA) a.write(Buffer.from(carryToA, "binary"));
  a.pipe(b);
  b.pipe(a);
  const end = () => {
    a.destroy();
    b.destroy();
  };
  a.on("error", end);
  b.on("error", end);
  a.on("close", end);
  b.on("close", end);
}

async function upstreamToken(m: NonNullable<Awaited<ReturnType<MailboxLookup>>>): Promise<string> {
  return accessTokenFor({
    cacheKey: `${m.provider}:${m.id}`,
    provider: m.provider,
    sealedRefreshToken: m.sealedRefreshToken,
  });
}

// ── SMTP ────────────────────────────────────────────────────────────────────────────

async function connectSmtpUpstream(spec: { host: string; port: number }, user: string, token: string): Promise<net.Socket> {
  const plain = net.connect({ host: spec.host, port: spec.port });
  plain.on("error", () => plain.destroy());
  await new Promise<void>((res, rej) => {
    plain.once("connect", () => res());
    plain.once("error", rej);
  });
  let r = lineReader(plain);
  const expect = async (code: string, what: string) => {
    // Multi-line replies use "250-" for every line but the last, which uses "250 ".
    for (;;) {
      const line = await r.next();
      if (line.startsWith(code + " ")) return line;
      if (line.startsWith(code + "-")) continue;
      throw new Error(`${what}: ${line}`);
    }
  };
  await expect("220", "upstream greeting");
  plain.write(`EHLO relay${CRLF}`);
  await expect("250", "upstream EHLO");
  plain.write(`STARTTLS${CRLF}`);
  await expect("220", "upstream STARTTLS");
  r.stop();

  const secure = tls.connect({ socket: plain, servername: spec.host });
  secure.on("error", () => secure.destroy());
  await new Promise<void>((res, rej) => {
    secure.once("secureConnect", () => res());
    secure.once("error", rej);
  });
  r = lineReader(secure);
  secure.write(`EHLO relay${CRLF}`);
  await expect("250", "upstream EHLO (tls)");
  secure.write(`AUTH XOAUTH2 ${xoauth2(user, token)}${CRLF}`);
  await expect("235", "upstream XOAUTH2");
  r.stop();
  return secure;
}

async function handleSmtp(client: net.Socket, opts: RelayOptions) {
  const log = opts.log || (() => {});
  const tlsOpts = { key: opts.tlsKey, cert: opts.tlsCert };
  let sock: net.Socket = client;
  let r = lineReader(sock);

  const say = (s: string) => sock.write(s + CRLF);
  say("220 relay ESMTP ready");

  let user = "";
  let pass = "";
  let secured = false;

  try {
    for (;;) {
      const line = await r.next();
      if (!line) continue;
      const [verb, ...rest] = line.split(" ");
      const v = verb.toUpperCase();

      if (v === "EHLO" || v === "HELO") {
        // Advertise only what we will actually honour before handing over to the pipe.
        if (secured) {
          say("250-relay");
          say("250-AUTH LOGIN PLAIN");
          say("250 8BITMIME");
        } else {
          say("250-relay");
          say("250-STARTTLS");
          say("250-AUTH LOGIN PLAIN");
          say("250 8BITMIME");
        }
        continue;
      }

      if (v === "STARTTLS") {
        if (!tlsOpts.key || !tlsOpts.cert) { say("454 TLS not configured"); continue; }
        say("220 Ready to start TLS");
        r.stop();
        const upgraded = new tls.TLSSocket(sock, { isServer: true, key: tlsOpts.key, cert: tlsOpts.cert });
        upgraded.on("error", () => upgraded.destroy());
        await new Promise<void>((res) => upgraded.once("secure", () => res()));
        sock = upgraded;
        r = lineReader(sock);
        secured = true;
        continue;
      }

      if (v === "AUTH") {
        const mech = (rest[0] || "").toUpperCase();
        if (mech === "PLAIN") {
          const inline = rest[1];
          const blob = inline || (say("334 "), await r.next());
          const parts = Buffer.from(blob, "base64").toString("utf8").split("\x00");
          user = parts[1] || "";
          pass = parts[2] || "";
        } else if (mech === "LOGIN") {
          say("334 VXNlcm5hbWU6");
          user = Buffer.from(await r.next(), "base64").toString("utf8");
          say("334 UGFzc3dvcmQ6");
          pass = Buffer.from(await r.next(), "base64").toString("utf8");
        } else {
          say("504 Unsupported authentication mechanism");
          continue;
        }

        const mb = await opts.lookup(user.toLowerCase().trim());
        if (!mb || !secretMatches(pass, mb.relaySecret)) {
          log(`smtp auth refused for ${user}`);
          say("535 5.7.8 Authentication credentials invalid");
          continue;
        }

        let up: net.Socket;
        try {
          const token = await upstreamToken(mb);
          const spec = PROVIDERS[mb.provider];
          up = await connectSmtpUpstream({ host: spec.smtpHost, port: spec.smtpPort }, mb.upstreamEmail, token);
        } catch (e) {
          log(`smtp upstream failed for ${user}: ${e instanceof Error ? e.message : e}`);
          say("454 4.7.0 Temporary authentication failure talking to the mail provider");
          continue;
        }

        say("235 2.7.0 Authentication successful");
        const carry = r.rest();
        r.stop();
        log(`smtp session open for ${user}`);
        join(sock, up, carry, "");
        return;
      }

      if (v === "QUIT") { say("221 Bye"); sock.end(); return; }
      if (v === "NOOP") { say("250 OK"); continue; }
      if (v === "RSET") { say("250 OK"); continue; }
      say("530 5.7.0 Authentication required");
    }
  } catch (e) {
    log(`smtp session error: ${e instanceof Error ? e.message : e}`);
    try { sock.destroy(); } catch { /* already gone */ }
  }
}

// ── IMAP ────────────────────────────────────────────────────────────────────────────

async function connectImapUpstream(spec: { host: string; port: number }, user: string, token: string): Promise<tls.TLSSocket> {
  const sock = tls.connect({ host: spec.host, port: spec.port, servername: spec.host });
  sock.on("error", () => sock.destroy());
  await new Promise<void>((res, rej) => {
    sock.once("secureConnect", () => res());
    sock.once("error", rej);
  });
  const r = lineReader(sock);
  const greet = await r.next();
  if (!/^\* (OK|PREAUTH)/i.test(greet)) throw new Error(`upstream greeting: ${greet}`);
  sock.write(`R1 AUTHENTICATE XOAUTH2 ${xoauth2(user, token)}${CRLF}`);
  for (;;) {
    const line = await r.next();
    if (line.startsWith("R1 OK")) break;
    if (line.startsWith("R1 ")) throw new Error(`upstream XOAUTH2: ${line}`);
    // A server may answer a failed SASL exchange with a continuation; an empty response
    // closes it out so we get a tagged error instead of hanging here.
    if (line.startsWith("+")) sock.write(CRLF);
  }
  r.stop();
  return sock;
}

async function handleImap(client: tls.TLSSocket, opts: RelayOptions) {
  const log = opts.log || (() => {});
  const r = lineReader(client);
  const say = (s: string) => client.write(s + CRLF);
  say("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN LOGIN] relay ready");

  try {
    for (;;) {
      const line = await r.next();
      if (!line) continue;
      const sp = line.indexOf(" ");
      const tag = sp === -1 ? line : line.slice(0, sp);
      const rest = sp === -1 ? "" : line.slice(sp + 1);
      const cmd = rest.split(" ")[0]?.toUpperCase() || "";

      if (cmd === "CAPABILITY") {
        say("* CAPABILITY IMAP4rev1 AUTH=PLAIN LOGIN");
        say(`${tag} OK CAPABILITY completed`);
        continue;
      }
      if (cmd === "NOOP") { say(`${tag} OK NOOP completed`); continue; }
      if (cmd === "LOGOUT") { say("* BYE"); say(`${tag} OK LOGOUT completed`); client.end(); return; }

      let user = "";
      let pass = "";
      if (cmd === "LOGIN") {
        // LOGIN user pass, either bare or quoted.
        const m = rest.match(/^LOGIN\s+("(?:[^"\\]|\\.)*"|\S+)\s+("(?:[^"\\]|\\.)*"|\S+)\s*$/i);
        if (!m) { say(`${tag} BAD LOGIN syntax`); continue; }
        const unq = (s: string) => (s.startsWith('"') ? s.slice(1, -1).replace(/\\(.)/g, "$1") : s);
        user = unq(m[1]);
        pass = unq(m[2]);
      } else if (cmd === "AUTHENTICATE" && /PLAIN/i.test(rest)) {
        say("+ ");
        const blob = await r.next();
        const parts = Buffer.from(blob, "base64").toString("utf8").split("\x00");
        user = parts[1] || "";
        pass = parts[2] || "";
      } else {
        say(`${tag} NO Authenticate first`);
        continue;
      }

      const mb = await opts.lookup(user.toLowerCase().trim());
      if (!mb || !secretMatches(pass, mb.relaySecret)) {
        log(`imap auth refused for ${user}`);
        say(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`);
        continue;
      }

      let up: tls.TLSSocket;
      try {
        const token = await upstreamToken(mb);
        const spec = PROVIDERS[mb.provider];
        up = await connectImapUpstream({ host: spec.imapHost, port: spec.imapPort }, mb.upstreamEmail, token);
      } catch (e) {
        log(`imap upstream failed for ${user}: ${e instanceof Error ? e.message : e}`);
        say(`${tag} NO [UNAVAILABLE] Could not reach the mail provider`);
        continue;
      }

      // The client is waiting on ITS tag, not ours — answer that, then get out of the way.
      say(`${tag} OK [CAPABILITY IMAP4rev1] LOGIN completed`);
      const carry = r.rest();
      r.stop();
      log(`imap session open for ${user}`);
      join(client, up, carry, "");
      return;
    }
  } catch (e) {
    log(`imap session error: ${e instanceof Error ? e.message : e}`);
    try { client.destroy(); } catch { /* already gone */ }
  }
}

// ── wiring ──────────────────────────────────────────────────────────────────────────

export function startRelay(opts: RelayOptions): { smtp: net.Server; imap: net.Server; close: () => Promise<void> } {
  const log = opts.log || (() => {});
  const smtpPort = opts.smtpPort ?? Number(process.env.MAIL_RELAY_SMTP_PORT ?? 2587);
  const imapPort = opts.imapPort ?? Number(process.env.MAIL_RELAY_IMAP_PORT ?? 2993);
  const host = opts.host ?? process.env.MAIL_RELAY_BIND ?? "0.0.0.0";

  /**
   * A dropped connection must not take the relay with it.
   *
   * These listeners face the open internet, so half-open connections, port scans and
   * health probes are constant background noise. A socket that errors with no handler
   * attached raises an unhandled 'error' event, which in Node is fatal to the PROCESS —
   * one `nc -z` would end sending for every mailbox. The handler goes on before any
   * await, because the gap before the first one is exactly when a probe disconnects.
   */
  const smtp = net.createServer((s) => {
    s.on("error", () => s.destroy());
    void handleSmtp(s, opts);
  });
  smtp.on("error", (e) => log(`smtp listener error: ${e.message}`));
  smtp.listen(smtpPort, host, () => log(`relay smtp listening on ${host}:${smtpPort}`));

  // IMAP is implicit TLS on 993 — there is no cleartext phase to upgrade from.
  const imap = tls.createServer({ key: opts.tlsKey, cert: opts.tlsCert }, (s) => {
    s.on("error", () => s.destroy());
    void handleImap(s, opts);
  });
  imap.on("error", (e) => log(`imap listener error: ${e.message}`));
  imap.listen(imapPort, host, () => log(`relay imap listening on ${host}:${imapPort}`));

  return {
    smtp,
    imap,
    close: () =>
      new Promise<void>((res) => {
        let n = 2;
        const done = () => { if (--n === 0) res(); };
        smtp.close(done);
        imap.close(done);
      }),
  };
}
