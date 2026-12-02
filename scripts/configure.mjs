// Interactive setup for a new Webflow → Mailchimp project.
//
//   pnpm configure             full setup (all steps)
//   pnpm configure --config    only regenerate forms.config.ts
//   pnpm configure --webhook   only create/replace the Webflow webhook
//
// Tokens are stored only in .env.local (git-ignored). The Webflow API token is
// only needed here, never in Webflow Cloud.
import { writeFileSync, existsSync } from "node:fs";
import { ask, askValid, confirm, api, readEnv, writeEnv, mailchimpRoot, mailchimpBase, closePrompts, c } from "./lib.mjs";

const args = process.argv.slice(2);
const only = args.includes("--config") ? "config" : args.includes("--webhook") ? "webhook" : null;
const WF = "https://api.webflow.com/v2";

async function main() {
  console.log(c.bold("\nWebflow → Mailchimp setup\n"));
  const env = readEnv();

  // 1. Credentials
  const required = (v) => (v ? "" : "Required");
  const wfToken = await askValid("Webflow API token (Forms: read)", required, { hidden: true, fallback: env.WEBFLOW_API_TOKEN });
  const siteId = await askValid("Webflow site ID (Site settings → General)", required, { fallback: env.WEBFLOW_SITE_ID });
  const mcKey = await askValid("Mailchimp API key", (v) => (/-[a-z]+\d+$/.test(v) ? "" : "Should end with a data center, e.g. -us21"), { hidden: true, fallback: env.MAILCHIMP_API_KEY });
  writeEnv({ WEBFLOW_API_TOKEN: wfToken, WEBFLOW_SITE_ID: siteId, MAILCHIMP_API_KEY: mcKey });
  console.log(c.green("✓ Saved to .env.local\n"));

  if (only !== "webhook") await generateConfig({ wfToken, siteId, mcKey });
  if (only !== "config") await setupWebhook({ wfToken, siteId, env });
  if (!only) printNextSteps();
}

// 2. Read forms from Webflow + merge fields from Mailchimp, suggest a mapping.
async function generateConfig({ wfToken, siteId, mcKey }) {
  console.log(c.bold("Reading forms from Webflow…"));
  const { forms = [] } = await api(`${WF}/sites/${siteId}/forms?limit=100`, { token: wfToken });

  // The same form placed on several pages shows up once per page; merge by name.
  const byName = new Map();
  for (const f of forms) {
    const fields = byName.get(f.displayName) ?? new Map();
    for (const field of Object.values(f.fields ?? {})) {
      if (field.userVisible !== false) fields.set(field.displayName, field.type);
    }
    byName.set(f.displayName, fields);
  }
  if (!byName.size) throw new Error("No forms found. Is the site published with at least one form?");

  console.log(c.bold("Reading audiences from Mailchimp…"));
  const { lists: audiences = [] } = await api(
    `${mailchimpRoot(mcKey)}/lists?count=100&fields=lists.id,lists.name,lists.stats.member_count`,
    { basic: mcKey },
  );
  if (!audiences.length) throw new Error("No audiences found in this Mailchimp account.");
  audiences.forEach((a, i) => console.log(`  ${i + 1}. ${a.name} ${c.dim(`(${a.id}, ${a.stats?.member_count ?? 0} contacts)`)}`));
  console.log();

  // Each audience can have different fields, so read them per audience (once).
  const mergeFieldCache = new Map();
  const mergeFieldsFor = async (id) => {
    if (!mergeFieldCache.has(id)) {
      const { merge_fields = [] } = await api(`${mailchimpBase(mcKey, id)}/merge-fields?count=100`, { basic: mcKey });
      mergeFieldCache.set(id, merge_fields);
      console.log(c.dim(`  Fields: ${merge_fields.map((m) => `${m.name} (${m.tag}, ${m.type})`).join(", ")}`));
    }
    return mergeFieldCache.get(id);
  };
  let lastPick = "1";

  const blocks = [];
  for (const [formName, fields] of byName) {
    console.log(`${c.bold(formName)} ${c.dim(`— fields: ${[...fields.keys()].join(", ")}`)}`);
    if (!(await confirm(`  Sync "${formName}" to Mailchimp?`))) continue;

    const pick = await askValid(
      `  Which audience? (1-${audiences.length})`,
      (v) => (audiences[Number(v) - 1] ? "" : `Enter a number from 1 to ${audiences.length}`),
      { fallback: lastPick },
    );
    lastPick = pick;
    const audience = audiences[Number(pick) - 1];
    const merge_fields = await mergeFieldsFor(audience.id);

    const lines = [];
    let consentField;
    for (const [field, type] of fields) {
      const target = suggest(field, type, merge_fields);
      if (type === "Checkbox" && /newsletter|subscribe|consent|agree|marketing/i.test(field)) {
        if (await confirm(`  Use checkbox "${field}" as marketing consent (only sync if ticked)?`)) consentField = field;
      }
      lines.push(`        ${JSON.stringify(field)}: ${JSON.stringify(target.tag)},${target.note ? ` // ${target.note}` : ""}`);
    }
    if (!lines.some((l) => l.includes('"EMAIL"'))) console.log(c.red(`  ⚠ No email field detected in "${formName}" — edit forms.config.ts`));
    blocks.push(
      `    ${JSON.stringify(formName)}: {\n` +
        `      audience: ${JSON.stringify(audience.id)}, // ${audience.name.replace(/\n/g, " ")}\n` +
        (consentField ? `      consentField: ${JSON.stringify(consentField)},\n` : "") +
        `      fields: {\n${lines.join("\n")}\n      },\n    },`,
    );
  }

  const doubleOptIn = await confirm("\nSend new contacts a confirmation email first (double opt-in)?", false);
  const file = `// Which Webflow forms sync to Mailchimp, and how their fields map.
// Generated by \`pnpm configure\` — review and edit freely. Forms not listed are ignored.
// Targets: a Mailchimp merge tag, or "EMAIL", "FULL_NAME" (split into FNAME/LNAME), "SKIP".
import { defineConfig } from "./lib/config-types";

export default defineConfig({
  doubleOptIn: ${doubleOptIn},
  forms: {
${blocks.join("\n")}
  },
});
`;
  if (existsSync("forms.config.ts") && !(await confirm("Overwrite existing forms.config.ts?"))) {
    console.log(file);
    return;
  }
  writeFileSync("forms.config.ts", file);
  console.log(c.green("✓ Wrote forms.config.ts — review it, especially lines marked with comments\n"));
}

// Guess the Mailchimp target for a Webflow field.
function suggest(field, type, mergeFields) {
  const n = field.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (type === "Email" || /^(email|emailaddress|e?mail)$/.test(n)) return { tag: "EMAIL" };
  if (/^(name|fullname|yourname)$/.test(n)) return { tag: "FULL_NAME" };

  const aliases = {
    FNAME: ["firstname", "fname", "givenname", "keresztnev"],
    LNAME: ["lastname", "lname", "surname", "familyname", "vezeteknev"],
    PHONE: ["phone", "phonenumber", "telephone", "mobile", "tel", "telefon"],
    MESSAGE: ["message", "comments", "comment", "yourmessage", "uzenet"],
  };
  for (const mf of mergeFields) {
    const names = [mf.tag.toLowerCase(), mf.name.toLowerCase().replace(/[^a-z0-9]/g, ""), ...(aliases[mf.tag] ?? [])];
    if (names.includes(n)) {
      // Address/birthday/date fields need Mailchimp-specific formats; a plain
      // text value would make Mailchimp reject the whole contact.
      if (["address", "birthday", "date"].includes(mf.type)) {
        return { tag: "SKIP", note: `matches ${mf.tag} (${mf.type}) but needs a special format — mapped to SKIP` };
      }
      return { tag: mf.tag };
    }
  }
  if (type === "Checkbox") return { tag: "SKIP" };
  return { tag: "SKIP", note: "no matching Mailchimp field — set a merge tag or leave SKIP" };
}

// 3. Create the form_submission webhook and store its signing secret.
async function setupWebhook({ wfToken, siteId, env }) {
  console.log(c.bold("Webhook"));
  const domain = (
    await askValid("Production domain (e.g. https://www.example.org)", (v) => (/^https:\/\/[^/\s]+\/?$/.test(v) ? "" : "Enter https://your-domain with no path"), { fallback: env.SITE_URL })
  ).replace(/\/$/, "");
  const basePath = (
    await askValid("Webflow Cloud mount path", (v) => (/^\/[\w-]+$/.test(v) ? "" : "Enter a path like /forms"), { fallback: env.BASE_PATH || "/forms" })
  );
  const url = `${domain}${basePath}/api/webflow-webhook`;
  writeEnv({ SITE_URL: domain, BASE_PATH: basePath });

  const { webhooks = [] } = await api(`${WF}/sites/${siteId}/webhooks`, { token: wfToken });
  const existing = webhooks.filter((w) => w.triggerType === "form_submission");
  for (const w of existing) {
    console.log(c.yellow(`  Existing form_submission webhook → ${w.url}`));
    // The signing secret is only shown at creation, so replacing is the only way to get a new one.
    if (await confirm("  Delete it? (needed to create a new one with a fresh secret)", w.url === url)) {
      await api(`${WF}/webhooks/${w.id}`, { token: wfToken, method: "DELETE" });
      console.log(c.green("  ✓ Deleted"));
    }
  }

  if (!(await confirm(`Create webhook → ${url}?`))) return;
  const created = await api(`${WF}/sites/${siteId}/webhooks`, {
    token: wfToken,
    method: "POST",
    body: { triggerType: "form_submission", url },
  });
  if (!created.secretKey) throw new Error(`Webhook created (${created.id}) but no secretKey in response`);
  writeEnv({ WEBFLOW_WEBHOOK_SECRET: created.secretKey });
  console.log(c.green(`✓ Webhook created (${created.id}); secret saved to .env.local as WEBFLOW_WEBHOOK_SECRET\n`));
}

function printNextSteps() {
  console.log(c.bold("Next steps"));
  console.log(`  1. Commit & push (forms.config.ts is part of the code; .env.local is never committed)
  2. In Webflow Cloud → Environment variables, add (copy values from .env.local):
       MAILCHIMP_API_KEY        ${c.yellow("secret")}
       WEBFLOW_WEBHOOK_SECRET   ${c.yellow("secret")}
       MAILCHIMP_AUDIENCE_ID    ${c.dim("optional — only for forms without an audience in forms.config.ts")}
       BASE_PATH                ${c.dim("plain, not secret — read at build time")}
     ${c.dim("Do NOT add WEBFLOW_API_TOKEN there — it's only for this script.")}
  3. Redeploy, then run: ${c.bold("pnpm verify")}
  4. Submit each form on the live site and check the Webflow Cloud logs for "Mailchimp upsert ok"
`);
}

main()
  .catch((err) => {
    console.error(c.red(`\n✗ ${err.message}`));
    process.exitCode = 1;
  })
  .finally(closePrompts);
