# Mail Merge for Thunderbird

Send a personalized email to everyone on a list, from your own Gmail or Google Workspace account, without leaving Thunderbird. You load a CSV, write the email once in Markdown with `{{fields}}`, check every message, send yourself a test, and then send for real at a safe pace.

The interface is in English, with Vietnamese available in Settings.

![Step 2: write the email once, see it filled in for each person](docs/images/mm-2-content.png)

## What it does

- **Lists from a sheet.** Pick a CSV file or paste straight from Google Sheets. The only required column is `email`; every other column becomes a merge field. Rows with a bad address or a missing field are flagged and never sent with a blank.
- **One template, many emails.** Subject and body take `{{first_name}}`, `{{company|your team}}` (a fallback when the cell is empty) and `:lower`, `:upper`, `:cap` to change case.
- **Per-person CC, BCC and attachments.** Optional `cc`, `bcc` and `attachments` columns, several values joined with `+`. Attachments are matched by file name in a folder you pick.
- **Check before you send.** Save the first few emails to Drafts with their real recipients, or send them to your own tester address tagged `[TEST → recipient]`. The real send stays locked until a test with the current content has gone out.
- **A send you have to mean.** You type `SEND 240` to send 240 emails. Emails go out one every 5 seconds by default, with a daily limit per sender (1500 for Workspace, 400 for personal Gmail) so you stay clear of Google's caps.
- **Send-only addresses.** Shared mailboxes like `marketing@` can be added as send-only: Thunderbird sends from them but never downloads their mail.
- **Reply tracking.** Replies that land in your inbox mark the row as replied, so a follow-up skips those people.
- **Export and import campaigns** as a file, to hand one to a colleague.

## The four steps

**1 · Recipients.** Load the list. Problem rows show in red with the reason.

![Step 1: recipients](docs/images/mm-1-recipients.png)

**2 · Content.** Pick the sender, write the subject and body. The preview on the right updates as you type.

**3 · Preview.** Step through every email exactly as it will be sent.

![Step 3: preview each email](docs/images/mm-3-preview.png)

**4 · Send.** Save drafts or send a test first, then type the confirmation and send.

![Step 4: test, then send](docs/images/mm-4-send.png)

Settings holds the language, send-only addresses, default sender, daily limit, gap between emails, tester address and default CC/BCC.

![Settings](docs/images/mm-5-settings.png)

## Install

Requires Thunderbird 153 or later.

1. Build the add-on: `scripts/package-xpi.sh` (needs [Bun](https://bun.sh), Python 3 and `zip`). It writes `package/mail-merge.xpi`.
2. In Thunderbird open **Tools → Add-ons and Themes**, click the gear icon, choose **Install Add-on From File…** and pick the `.xpi`.
3. A **Mail Merge** button appears in the Spaces toolbar on the left.

The first time you send, Thunderbird asks you to allow the add-on to send mail in the background. Click **Allow sending** in step 4.

## Optional: build campaigns with Claude Desktop

`mcp/mail-merge-mcp.ts` is a small MCP server (no dependencies, runs on Bun) that lets Claude Desktop create and edit campaigns, preview messages, save drafts and send tests in your Thunderbird. It cannot do the real send and cannot delete anything: that always stays with you, inside Thunderbird.

Add it to `claude_desktop_config.json`:

```json
"mcpServers": {
  "mail-merge": { "command": "/path/to/bun", "args": ["/path/to/thunderbird-mail-merge/mcp/mail-merge-mcp.ts"] }
}
```

Keep the Mail Merge tab open in Thunderbird; it connects to the server on `127.0.0.1:47811` within a few seconds.

## Development

```sh
bun test                         # unit tests
bun scripts/tb-dev.ts start      # relaunch Thunderbird with the local debugger on :6000
bun scripts/tb-dev.ts load       # load src/ as a temporary add-on
bun scripts/tb-dev.ts reload     # after editing files
bun scripts/tb-dev.ts shot x.png # screenshot the Thunderbird window
```

UI strings are English in the source and translated in `src/lib/i18n-vi.js`; `test/i18n.test.js` fails if a string has no Vietnamese entry.

Sibling add-on: [Mail Desk](https://github.com/blacklogos/thunderbird-mail-desk), a chat and ticket view over your Thunderbird inbox.

## License

MIT. See [LICENSE](LICENSE).
