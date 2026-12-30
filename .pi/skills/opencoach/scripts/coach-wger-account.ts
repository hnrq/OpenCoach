import * as fs from "fs";
import * as path from "path";
import * as crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { athleteTokenPath } from "./athlete.ts";

/**
 * OpenCoach: coach-wger-account.ts
 * Creates (or looks up) a wger athlete account on the wger host and stores its
 * API token as the active one for the CLI / wger MCP.
 *
 * wger has no REST endpoint for creating users and its API is strictly scoped
 * to the token owner, so account creation runs manage.py on the wger host over
 * SSH, and every later write goes through that account's token.
 *
 * Usage: coach-wger-account <username> [--name "First Last"] [--no-token]
 *   --name "First Last"   first/last name to set on a new account
 *   --no-token            create the account but do not switch the local token
 *
 * Env:
 *   WGER_SSH_HOST  default root@192.168.15.8
 *   WGER_SSH_KEY   default ~/.ssh/pi
 *   WGER_REMOTE_DIR default /opt/wger
 */

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  console.log(`
Usage: opencoach wger-account <username> [--name "First Last"] [--no-token]

Creates the wger account (random password, printed once) on the wger host,
prints its API token and writes it to ~/.config/opencoach/athletes/<slug>.token so
opencoach acts as that athlete (the legacy ~/.config/opencoach/wger.token is kept
in sync for the wger MCP).

Env: WGER_SSH_HOST (default root@192.168.15.8), WGER_SSH_KEY (default ~/.ssh/pi),
     WGER_REMOTE_DIR (default /opt/wger)
`);
  process.exit(0);
}

const username = args.find((a) => !a.startsWith("--"));
if (!username || !/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
  console.error("Error: <username> is required (3-30 chars: letters, digits, _ . -)");
  process.exit(1);
}
const nameIdx = args.indexOf("--name");
const fullName = nameIdx === -1 ? "" : args[nameIdx + 1] ?? "";
const [firstName, ...rest] = fullName.split(" ");
const lastName = rest.join(" ");
const switchToken = !args.includes("--no-token");

const password = crypto.randomBytes(9).toString("base64url");
const sshKey = process.env.WGER_SSH_KEY ?? path.join(process.env.HOME ?? "", ".ssh", "pi");
const sshHost = process.env.WGER_SSH_HOST ?? "root@192.168.15.8";
const remoteDir = process.env.WGER_REMOTE_DIR ?? "/opt/wger";

const python = `
import json
from django.contrib.auth.models import User
from rest_framework.authtoken.models import Token

username = ${JSON.stringify(username)}
password = ${JSON.stringify(password)}
first = ${JSON.stringify(firstName)}
last = ${JSON.stringify(lastName)}

u = User.objects.filter(username=username).first()
created = u is None
if created:
    u = User(username=username, first_name=first, last_name=last)
    u.set_password(password)
    u.save()
tok, _ = Token.objects.get_or_create(user=u)
print("ACCOUNT_JSON " + json.dumps({
    "username": u.username,
    "id": u.id,
    "created": created,
    "password": password if created else None,
    "token": tok.key,
}))
`;
const b64 = Buffer.from(python, "utf8").toString("base64");

const quotedDir = `'${remoteDir.replace(/'/g, "'\\''")}'`;
const remote = `cd ${quotedDir} && echo ${b64} | base64 -d | docker compose exec -T web ./manage.py shell`;
const run = spawnSync("ssh", ["-i", sshKey, "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", sshHost, remote], {
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});

if (run.status !== 0) {
  console.error(run.stderr?.trim() || `ssh exited with ${run.status}`);
  process.exit(run.status ?? 1);
}

const line = (run.stdout ?? "").split("\n").find((l) => l.startsWith("ACCOUNT_JSON "));
if (!line) {
  console.error("No account confirmation from the wger host. Output:");
  console.error((run.stdout ?? "").slice(-600));
  process.exit(1);
}
const account = JSON.parse(line.slice("ACCOUNT_JSON ".length));

console.log(account.created ? `✓ wger account created: ${account.username} (id ${account.id})` : `• wger account already exists: ${account.username} (id ${account.id})`);
if (account.password) console.log(`  password: ${account.password}  (printed once — change it in wger → Settings)`);
if (switchToken) {
  const tokenPath = athleteTokenPath();
  fs.mkdirSync(path.dirname(tokenPath), { recursive: true });
  fs.writeFileSync(tokenPath, `${account.token}\n`, { mode: 0o600 });
  console.log(`  active token written to ${tokenPath}`);
  // The wger MCP reads the legacy single-token file, so keep it in sync.
  const legacy = path.join(process.env.HOME ?? "", ".config", "opencoach", "wger.token");
  fs.writeFileSync(legacy, `${account.token}\n`, { mode: 0o600 });
} else {
  console.log(`  API token: ${account.token}`);
}
