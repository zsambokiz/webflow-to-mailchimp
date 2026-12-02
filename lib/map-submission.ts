import type { FormConfig } from "./config-types";

export type Contact = {
  /** Undefined means "use MAILCHIMP_AUDIENCE_ID". */
  audienceId?: string;
  email: string;
  mergeFields: Record<string, string>;
  tags: string[];
};

export type MapResult = { ok: true; contact: Contact } | { ok: false; reason: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CHECKED = new Set(["true", "on", "yes", "1", "checked"]);

// Webflow field names are matched case- and whitespace-insensitively, so a
// small rename like "E-mail " vs "e-mail" in the Designer doesn't break syncing.
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function mapSubmission(
  formName: string,
  form: FormConfig,
  data: Record<string, unknown>,
): MapResult {
  const values = new Map<string, string>();
  for (const [k, v] of Object.entries(data ?? {})) {
    if (v !== null && v !== undefined) values.set(norm(k), String(v).trim());
  }
  const get = (field: string) => values.get(norm(field)) ?? "";

  if (form.consentField && !CHECKED.has(get(form.consentField).toLowerCase())) {
    return { ok: false, reason: `consent box "${form.consentField}" not ticked` };
  }

  let email = "";
  const mergeFields: Record<string, string> = {};

  for (const [field, target] of Object.entries(form.fields)) {
    const value = get(field);
    if (!value || target === "SKIP") continue;

    if (target === "EMAIL") {
      email = value.toLowerCase();
    } else if (target === "FULL_NAME") {
      const [first, ...rest] = value.split(/\s+/);
      mergeFields.FNAME = first;
      if (rest.length) mergeFields.LNAME = rest.join(" ");
    } else {
      mergeFields[target] = value;
    }
  }

  if (!EMAIL_RE.test(email)) return { ok: false, reason: "no valid email" };
  return {
    ok: true,
    contact: { audienceId: form.audience, email, mergeFields, tags: form.tags ?? [formName] },
  };
}
