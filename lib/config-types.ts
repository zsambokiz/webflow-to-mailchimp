// Types for forms.config.ts. Each Webflow form (by its exact name in the
// Designer) maps its fields to Mailchimp merge tags.
//
// Special targets:
//   "EMAIL"      the subscriber's email address (required, exactly one per form)
//   "FULL_NAME"  split on the first space into FNAME / LNAME
//   "SKIP"       ignore this field

export type FieldTarget = "EMAIL" | "FULL_NAME" | "SKIP" | (string & {});

export type FormConfig = {
  /**
   * Mailchimp audience ID for this form (Audience → Settings → Audience name and
   * defaults). Falls back to the MAILCHIMP_AUDIENCE_ID env var when omitted.
   */
  audience?: string;
  /** Webflow field name (as in the Designer) -> Mailchimp merge tag or special target. */
  fields: Record<string, FieldTarget>;
  /** Mailchimp tags added to the contact. Defaults to [form name]. */
  tags?: string[];
  /**
   * Optional consent checkbox (Webflow field name). If set, the contact is only
   * sent to Mailchimp when this checkbox is ticked.
   */
  consentField?: string;
};

export type AppConfig = {
  /** Keys are the exact Webflow form names. Forms not listed here are ignored. */
  forms: Record<string, FormConfig>;
  /** Send new contacts a confirmation email before subscribing them. */
  doubleOptIn?: boolean;
};

export const defineConfig = (config: AppConfig) => config;
