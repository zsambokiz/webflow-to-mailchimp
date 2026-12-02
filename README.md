# Webflow → Mailchimp (config template)

Free template that syncs Webflow form submissions to Mailchimp, without Zapier or Make. Each form can go to its own audience;
each contact is added or updated and tagged with the form's name. Runs as a Next.js app on Webflow Cloud.

## New project in ~15 minutes

1. **Use this template**, clone it, and run `pnpm install`.
2. **Create tokens:**
   - Webflow API token with **Forms: read** (Site settings → Apps & integrations → API access).
   - Mailchimp API key and audience ID.
3. **Webflow Cloud:** connect the repo, choose a mount path (e.g. `/forms`), and deploy once.
4. **In a terminal, run:**
   ```bash
   pnpm configure
   ```
   It reads your forms and Mailchimp fields, writes `forms.config.ts`, creates the
   webhook, and saves the secret to `.env.local`.
5. **Review `forms.config.ts`**, then commit and push.
6. **Add the Webflow Cloud environment variables** the script lists, then redeploy.
7. **Check the endpoint:**
   ```bash
   pnpm verify
   ```
   Then submit each form once.

Partial reruns: `pnpm configure --config` or `pnpm configure --webhook`.

## forms.config.ts

```ts
"Contact Form": {
  audience: "a1b2c3d4e5",              // optional: this form's audience (else MAILCHIMP_AUDIENCE_ID)
  consentField: "Newsletter",          // optional: only sync if this checkbox is ticked
  tags: ["Contact Form"],              // optional: defaults to the form name
  fields: {
    Name: "FULL_NAME",                 // split into FNAME / LNAME
    Email: "EMAIL",                    // required
    Message: "MESSAGE",                // any Mailchimp merge tag
    "How did you hear": "SKIP",        // ignored
  },
},
```

Forms not listed are ignored. Field names match the Designer names, ignoring
capitalisation. Only non-empty values are sent.

## Responses

| Status | When |
|---|---|
| 401 | Missing, invalid, or stale (>5 min) signature |
| 500 | `WEBFLOW_WEBHOOK_SECRET` not set |
| 200 | Accepted. The Mailchimp sync runs after the response, with one retry on 429/5xx. Unconfigured forms, missing emails and unticked consent boxes are skipped with a 200. |

## Requirements

- A Webflow site on a plan that includes **Webflow Cloud**, with at least one published form
- A Mailchimp account and API key
- Node 20+ and pnpm

The webhook handler is plain Next.js, so it also runs on Vercel or any Node host;
leave `BASE_PATH` empty there.

## License

MIT. Free to use for your own and client sites.

Built by [Zoltan Zsamboki](https://zoltanzsamboki.dev). Need it set up for you? Get in touch.
