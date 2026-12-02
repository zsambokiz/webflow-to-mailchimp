// Checks the deployed endpoint without needing any secrets:
//   GET  → 405  (route exists)
//   POST → 401  (secret is loaded and signatures are enforced)
import { fileURLToPath } from "node:url";
import { readEnv, c } from "./lib.mjs";

export async function verify(url) {
  const get = await fetch(url);
  const post = await fetch(url, { method: "POST", body: "{}" });
  const body = await post.text();

  const ok = (cond, good, bad) => console.log(cond ? c.green(`✓ ${good}`) : c.red(`✗ ${bad}`));
  ok(get.status === 405, "Endpoint is deployed", `GET returned ${get.status} (expected 405) — wrong URL/mount path, or not deployed`);
  if (post.status === 500 && body.includes("misconfigured")) {
    console.log(c.red("✗ WEBFLOW_WEBHOOK_SECRET is not set in Webflow Cloud (or not redeployed since)"));
  } else {
    ok(post.status === 401, "Secret loaded, signatures enforced", `POST returned ${post.status}: ${body}`);
  }
  return get.status === 405 && post.status === 401;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = readEnv();
  const url = process.argv[2] ?? (env.SITE_URL && `${env.SITE_URL}${env.BASE_PATH ?? ""}/api/webflow-webhook`);
  if (!url) {
    console.error("Usage: pnpm verify <webhook URL>   (or run pnpm configure first)");
    process.exit(1);
  }
  console.log(c.dim(url));
  process.exit((await verify(url)) ? 0 : 1);
}
