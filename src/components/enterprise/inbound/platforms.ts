export type Guide = { key: string; label: string; steps: string[]; code?: (url: string) => string; codeLabel?: string };

export const SNIPPET_GUIDES: Guide[] = [
  { key: "html", label: "Any website (HTML)", steps: ["Open the HTML template that every page uses (often header.html, layout.html or index.html).", "Paste the snippet just before the closing </head> tag.", "Publish the site, open a page in your browser, then click Verify installation below."] },
  { key: "wordpress", label: "WordPress", steps: ["Install the free “WPCode – Insert Headers and Footers” plugin (or use your theme's header settings).", "Go to Code Snippets → Header & Footer and paste the snippet into the Header box.", "Save, clear any caching plugin, then verify the installation."] },
  { key: "webflow", label: "Webflow", steps: ["Open Site settings → Custom code.", "Paste the snippet into Head code and save.", "Publish the site (custom code only runs on the published site), then verify."] },
  { key: "wix", label: "Wix", steps: ["Open Settings → Custom code → Add custom code.", "Paste the snippet, apply it to All pages, and place it in Head.", "Publish, then verify."] },
  { key: "squarespace", label: "Squarespace", steps: ["Open Settings → Developer tools → Code injection.", "Paste the snippet into Header and save.", "Verify once the site is live."] },
  { key: "shopify", label: "Shopify", steps: ["Open Online Store → Themes → … → Edit code.", "Open layout/theme.liquid and paste the snippet just before </head>.", "Save, then verify."] },
  { key: "gtm", label: "Google Tag Manager", steps: ["Create a new tag of type Custom HTML and paste the snippet.", "Set the trigger to All Pages (Page View) and publish the container.", "Open your site, then verify. Tag Manager scripts load after the page, so if it isn't found right away, check again in a minute."] },
  { key: "react", label: "React / Next.js", steps: ["Next.js: add the snippet with next/script (strategy=\"afterInteractive\") in your root layout.", "Other React apps: paste it into public/index.html inside <head>.", "Forms that submit with fetch still work because the snippet listens for the browser's submit event. For forms without a <form> element, call HarvinInbound.track() directly (see Advanced)."] },
];

export const WEBHOOK_PLATFORMS: Guide[] = [
  { key: "webflow", label: "Webflow forms", steps: ["In Webflow, open Site settings → Apps & integrations → Webhooks.", "Click Add webhook, choose the trigger type Form submission, and paste the Harvin webhook URL.", "Submit your form once on the published site. The fields will appear here for mapping."] },
  { key: "typeform", label: "Typeform", steps: ["Open the form → Connect → Webhooks → Add a webhook.", "Paste the Harvin webhook URL, save, and switch the webhook on.", "Use View deliveries → Send test request, or submit the form once. The answers arrive under form_response.answers."] },
  { key: "jotform", label: "Jotform", steps: ["Open the form → Settings → Integrations → search Webhooks.", "Paste the Harvin webhook URL and complete the integration.", "Submit the form once to send the first payload."] },
  { key: "elementor", label: "WordPress: Elementor Forms", steps: ["Edit the form widget → Actions After Submit → add Webhook.", "In the new Webhook section, paste the Harvin webhook URL and turn on Advanced Data.", "Update the page and submit the form once."] },
  { key: "gravity", label: "WordPress: Gravity Forms", steps: ["Install the official Webhooks Add-On.", "Form settings → Webhooks → Add new: Request URL = Harvin webhook URL, method POST, format JSON, body All fields.", "Save and submit the form once."] },
  { key: "cf7", label: "WordPress: Contact Form 7 / WPForms", steps: ["Contact Form 7: install the free “CF7 to Webhook” plugin, then paste the Harvin URL in the form's Webhook tab.", "WPForms: use the Webhooks addon (Pro/Elite): Settings → Webhooks → Add webhook with the Harvin URL, method POST, format JSON.", "Submit the form once."] },
  { key: "hubspot", label: "HubSpot forms", steps: ["HubSpot can call a webhook from a workflow (needs Operations Hub Professional): Automation → Workflows → Contact-based, enrolment trigger Form submission.", "Add the action Send a webhook, method POST, and paste the Harvin URL. Include the contact properties you want to map.", "No Operations Hub? Use Zapier or Make with the HubSpot “New form submission” trigger instead."] },
  {
    key: "google", label: "Google Forms", steps: ["Open the form → ⋮ → Apps Script and paste the script below. No edits needed, as the URL is already included.", "Save, then click Triggers (clock icon) → Add trigger: function onFormSubmit, event source From form, event type On form submit. Approve the permissions.", "Submit the form once."],
    codeLabel: "Apps Script",
    code: (url) => `function onFormSubmit(e) {
  var data = {};
  e.response.getItemResponses().forEach(function (r) {
    data[r.getItem().getTitle()] = r.getResponse();
  });
  data.email = data.email || e.response.getRespondentEmail();
  data.submission_id = e.response.getId();
  UrlFetchApp.fetch("${url}", {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(data),
    muteHttpExceptions: true
  });
}`,
  },
  { key: "zapier", label: "Zapier / Make", steps: ["Create a Zap (or Make scenario) with your form tool's “New submission” trigger.", "Add the action Webhooks by Zapier → POST (Make: HTTP → Make a request) to the Harvin URL, payload type JSON, and add the fields you want.", "Test the step. The payload will appear here for mapping."] },
  {
    key: "custom", label: "Your own code / API", steps: ["When your form is submitted, send a POST request from your server with a JSON or form-encoded body.", "Add an X-Event-Id header with your own submission ID. Retries with the same ID are ignored, so leads are never duplicated.", "Responses: 200 means stored. For 4xx, fix the request and don't retry. For 429 or 5xx, retry with backoff."],
    codeLabel: "Example request",
    code: (url) => `curl -X POST "${url}" \\
  -H "Content-Type: application/json" \\
  -H "X-Event-Id: submission-12345" \\
  -d '{
    "full_name": "Priya Raman",
    "work_email": "priya@cloudnine-saas.com",
    "company": "CloudNine SaaS",
    "job_title": "Marketing Director",
    "company_size": "450",
    "country": "India",
    "state": "Karnataka",
    "message": "Looking for a demo next week"
  }'`,
  },
];

export const SAMPLE_PAYLOAD = `{
  "full_name": "Priya Raman",
  "work_email": "priya@cloudnine-saas.com",
  "company": "CloudNine SaaS",
  "job_title": "Marketing Director",
  "company_size": "450",
  "country": "India",
  "state": "Karnataka",
  "budget": "25-50k",
  "message": "Looking for a demo next week"
}`;
