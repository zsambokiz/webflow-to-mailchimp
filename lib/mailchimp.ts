import type { Contact } from "./map-submission";

// Adds or updates a member in the form's Mailchimp audience using the batch endpoint
// with update_existing=true (an upsert), then applies the form's tags.
// MAILCHIMP_API_KEY never leaves the server.

export class MailchimpError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

export async function upsertMailchimpMember(contact: Contact, doubleOptIn = false): Promise<void> {
  const apiKey = process.env.MAILCHIMP_API_KEY;
  if (!apiKey) throw new MailchimpError("MAILCHIMP_API_KEY is not set", false);
  const listId = contact.audienceId || process.env.MAILCHIMP_AUDIENCE_ID;
  if (!listId) {
    throw new MailchimpError("No audience: set `audience` on the form in forms.config.ts or MAILCHIMP_AUDIENCE_ID", false);
  }

  // Data center is the suffix of the API key, e.g. "abc123-us21" -> "us21".
  const base = `https://${apiKey.split("-").pop()}.api.mailchimp.com/3.0/lists/${listId}`;
  const headers = {
    Authorization: `Basic ${btoa(`anystring:${apiKey}`)}`,
    "Content-Type": "application/json",
  };

  // Only non-empty fields are sent (see mapSubmission), so a short form never
  // wipes data that a longer form stored earlier.
  const res = await fetch(base, {
    method: "POST",
    headers,
    body: JSON.stringify({
      update_existing: true,
      members: [
        {
          email_address: contact.email,
          status: doubleOptIn ? "pending" : "subscribed", // only applied to new members
          merge_fields: contact.mergeFields,
        },
      ],
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new MailchimpError(`Mailchimp ${res.status}: ${detail}`, res.status === 429 || res.status >= 500);
  }

  type Member = { id: string };
  const result = (await res.json()) as {
    new_members?: Member[];
    updated_members?: Member[];
    errors?: { email_address: string; error: string; error_code: string }[];
  };
  if (result.errors?.length) {
    const e = result.errors[0];
    throw new MailchimpError(`Mailchimp rejected ${e.email_address}: ${e.error_code} ${e.error}`, false);
  }

  // The member id is the subscriber hash, which the tags endpoint needs.
  const memberId = result.new_members?.[0]?.id ?? result.updated_members?.[0]?.id;
  if (!memberId || !contact.tags.length) return;

  const tagRes = await fetch(`${base}/members/${memberId}/tags`, {
    method: "POST",
    headers,
    body: JSON.stringify({ tags: contact.tags.map((name) => ({ name, status: "active" })) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tagRes.ok) {
    // Contact is already saved; don't retry the whole upsert for a tag failure.
    console.error(`Mailchimp tags failed: ${tagRes.status} ${await tagRes.text().catch(() => "")}`);
  }
}
