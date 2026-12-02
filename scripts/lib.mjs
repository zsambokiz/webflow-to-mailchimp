// Shared helpers for the setup scripts (run locally with Node, not deployed).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import readline from "node:readline";

export const ENV_FILE = ".env.local";

export function readEnv() {
  if (!existsSync(ENV_FILE)) return {};
  const env = {};
  for (const line of readFileSync(ENV_FILE, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^["']|["']$/g, "");
  }
  return env;
}

// Updates keys in .env.local in place, keeping comments and other lines.
export function writeEnv(updates) {
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8").replace(/\n+$/, "").split("\n") : [];
  for (const [key, value] of Object.entries(updates)) {
    const i = lines.findIndex((l) => l.match(new RegExp(`^\\s*${key}\\s*=`)));
    if (i >= 0) lines[i] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  writeFileSync(ENV_FILE, lines.join("\n").replace(/\n*$/, "\n"));
}

// One shared readline with a line queue, so answers typed or pasted ahead of a
// prompt (or piped in) are never lost.
let rl;
let muted = false;
const lines = [];
const waiting = [];
function getRl() {
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
    const write = rl._writeToOutput.bind(rl);
    // While muted (token prompts), typed characters are not echoed.
    rl._writeToOutput = (s) => { if (!muted) write(s); };
    rl.on("line", (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)));
    rl.on("close", () => waiting.splice(0).forEach((resolve) => resolve("")));
  }
  return rl;
}
export const closePrompts = () => rl?.close();

// Prompts for input; with hidden=true, typed characters are not echoed (for tokens).
export async function ask(question, { hidden = false, fallback = "" } = {}) {
  const suffix = fallback && !hidden ? ` [${fallback}]` : fallback ? " [saved — Enter to keep]" : "";
  getRl();
  process.stdout.write(`${question}${suffix}: `);
  muted = hidden;
  const answer = lines.length ? lines.shift() : await new Promise((resolve) => waiting.push(resolve));
  muted = false;
  process.stdout.write(hidden || !process.stdin.isTTY ? "\n" : "");
  return answer.trim() || fallback;
}

// Asks until the answer passes `check` (which returns an error message or nothing).
export async function askValid(question, check, opts) {
  for (;;) {
    const answer = await ask(question, opts);
    const error = check(answer);
    if (!error) return answer;
    console.log(c.red(`  ${error}`));
    if (!process.stdin.isTTY && !answer) throw new Error(`No valid answer for "${question}"`);
  }
}

export async function confirm(question, defaultYes = true) {
  const a = (await ask(`${question} (${defaultYes ? "Y/n" : "y/N"})`)).toLowerCase();
  return a ? a.startsWith("y") : defaultYes;
}

export async function api(url, { token, basic, method = "GET", body } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: basic ? `Basic ${Buffer.from(`any:${basic}`).toString("base64")}` : `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url.replace(/\?.*/, "")} → ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

export const mailchimpRoot = (key) => `https://${key.split("-").pop()}.api.mailchimp.com/3.0`;
export const mailchimpBase = (key, listId) => `${mailchimpRoot(key)}/lists/${listId}`;

export const c = {
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
};
