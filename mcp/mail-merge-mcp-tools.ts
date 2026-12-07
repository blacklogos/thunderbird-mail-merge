// Tool list shown to Claude. The handlers live in the add-on (src/ui/mcp-tools.js).

const id = { campaign_id: { type: "string", description: "Campaign id from list_campaigns." } };

const fields = {
  name: { type: "string", description: "Campaign name shown in the Mail Merge rail." },
  subject: { type: "string", description: "Subject line. May use {{column}} merge fields." },
  markdown: {
    type: "string",
    description: "Email body in Markdown. Merge fields are {{column}} with column names lowercased, spaces as _. " +
      "Rows missing a field are blocked, never sent with a blank.",
  },
  list_csv: {
    type: "string",
    description: "Recipient list as CSV or TSV text with a header row. Required column: email. Optional: cc, bcc, " +
      "attachments (several values joined with +). Every other column is a merge field. Replacing the list keeps " +
      "the sent/replied/skipped state of addresses already in it.",
  },
  sender_email: { type: "string", description: "Send from this address. Must be an identity in the user's Thunderbird." },
  cc: { type: "string", description: "CC added to every email (comma separated)." },
  bcc: { type: "string", description: "BCC added to every email (comma separated)." },
  append_signature: { type: "boolean", description: "Append the sender identity's Thunderbird signature." },
};

export const TOOLS = [
  {
    name: "list_campaigns",
    description: "List Mail Merge campaigns with sender, recipient count, send status counts and whether a current test send exists.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_campaign",
    description: "Full detail of one campaign: subject, Markdown body, columns, recipients with status, rows that cannot be sent and why, today's remaining sending budget.",
    inputSchema: {
      type: "object",
      properties: { ...id, rows: { type: "integer", minimum: 0, maximum: 500, description: "How many recipient rows to include (default 20)." } },
      required: ["campaign_id"],
    },
  },
  {
    name: "create_campaign",
    description: "Create a campaign and open it in Thunderbird. Attachments cannot be added here: the user picks the folder in Thunderbird.",
    inputSchema: { type: "object", properties: fields, required: ["name"] },
  },
  {
    name: "update_campaign",
    description: "Change a campaign. Only the fields given change. Editing subject, body, sender, CC/BCC or signature means a new test send is needed before the user can send for real.",
    inputSchema: { type: "object", properties: { ...id, ...fields }, required: ["campaign_id"] },
  },
  {
    name: "preview_message",
    description: "The exact email one row will get: from, to, cc, bcc, subject, attachments, body, and blockers (reasons it cannot be sent).",
    inputSchema: {
      type: "object",
      properties: {
        ...id,
        row: { type: "integer", minimum: 1, description: "Row number, 1 = first recipient." },
        format: { type: "string", enum: ["text", "html"], description: "Body as plain text (default) or the HTML that is sent." },
      },
      required: ["campaign_id", "row"],
    },
  },
  {
    name: "save_drafts",
    description: "Dry run: build the first N ready emails with their real recipients and save them to the sender's Drafts folder. Nothing is sent.",
    inputSchema: { type: "object", properties: { ...id, count: { type: "integer", minimum: 1, maximum: 20, description: "Default 3." } }, required: ["campaign_id"] },
  },
  {
    name: "send_test",
    description: "Send the first N ready emails to the tester address from Mail Merge settings only (never to recipients), subject tagged [TEST → recipient], CC/BCC dropped. Required before the user can do the real send.",
    inputSchema: { type: "object", properties: { ...id, count: { type: "integer", minimum: 1, maximum: 3, description: "Default 1." } }, required: ["campaign_id"] },
  },
];
