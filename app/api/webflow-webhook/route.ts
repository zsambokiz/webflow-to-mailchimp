import { after, NextResponse } from "next/server";
import config from "@/forms.config";
import { verifyWebflowSignature } from "@/lib/webflow-signature";
import { mapSubmission } from "@/lib/map-submission";
import { MailchimpError, upsertMailchimpMember } from "@/lib/mailchimp";

type WebflowFormWebhook = {
  triggerType?: string;
  payload?: { name?: string; formId?: string; data?: Record<string, unknown> };
};

export async function POST(req: Request) {
  const secret = process.env.WEBFLOW_WEBHOOK_SECRET;
  if (!secret) {
    console.error("WEBFLOW_WEBHOOK_SECRET is not set");
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  // Signature is computed over the exact raw body, so read text before parsing.
  const rawBody = await req.text();
  const valid = await verifyWebflowSignature(
    rawBody,
    req.headers.get("x-webflow-timestamp"),
    req.headers.get("x-webflow-signature"),
    secret,
  );
  if (!valid) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  let event: WebflowFormWebhook;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (event.triggerType !== "form_submission") {
    return NextResponse.json({ ok: true, ignored: event.triggerType ?? "unknown" });
  }

  const formName = event.payload?.name ?? "";
  const form = config.forms[formName];
  if (!form) {
    console.log(`Form "${formName}" is not in forms.config.ts; skipping`);
    return NextResponse.json({ ok: true, ignored: "form not configured" });
  }

  // Unmappable submissions get a 200 so Webflow doesn't retry them forever.
  const mapped = mapSubmission(formName, form, event.payload?.data ?? {});
  if (!mapped.ok) {
    console.warn(`Form "${formName}": ${mapped.reason}; skipping`);
    return NextResponse.json({ ok: true, ignored: mapped.reason });
  }

  // Respond immediately; do the Mailchimp call after the response is sent.
  after(async () => {
    const sync = () => upsertMailchimpMember(mapped.contact, config.doubleOptIn);
    try {
      await sync();
      console.log(`Mailchimp upsert ok for form "${formName}"`);
    } catch (err) {
      // One quick retry for transient failures (429 / 5xx / network).
      if (!(err instanceof MailchimpError) || err.retryable) {
        await new Promise((r) => setTimeout(r, 2000));
        try {
          await sync();
          console.log(`Mailchimp upsert ok for form "${formName}" (after retry)`);
          return;
        } catch (retryErr) {
          err = retryErr;
        }
      }
      console.error(`Mailchimp upsert failed for form "${formName}":`, err instanceof Error ? err.message : err);
    }
  });

  return NextResponse.json({ ok: true });
}
