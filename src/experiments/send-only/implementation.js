/* Experiment API: send-only identities.
 * The WebExtension API can create identities but not outgoing (SMTP) servers,
 * so this privileged part creates both: smtp.gmail.com:465 SSL with OAuth2 for
 * the address, and an identity on the default account that sends through it.
 * Thunderbird never opens that address's inbox, so nothing is downloaded.
 * Google sign-in happens on the first send. */

/* global ChromeUtils, Ci, Services */
var { ExtensionCommon } = ChromeUtils.importESModule("resource://gre/modules/ExtensionCommon.sys.mjs");
var { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const MARK = "mail_merge_send_only";
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;
const fail = (msg) => { throw new ExtensionUtils.ExtensionError(msg); };

// The identity goes on the default account; Local Folders cannot send.
function hostAccount() {
  const am = MailServices.accounts;
  const usable = (a) => a && a.incomingServer && a.incomingServer.type !== "none";
  return usable(am.defaultAccount) ? am.defaultAccount : am.accounts.find(usable) || null;
}

function accountOf(identity) {
  return MailServices.accounts.accounts.find((a) => a.identities.some((i) => i.key === identity.key)) || null;
}

const describe = (i) => ({ identityId: i.key, email: i.email, fullName: i.fullName, serverKey: i.smtpServerKey, accountId: accountOf(i)?.key || null });

this.sendOnly = class extends ExtensionCommon.ExtensionAPI {
  getAPI() {
    return {
      sendOnly: {
        async create(email, fullName) {
          email = String(email || "").trim().toLowerCase();
          if (!EMAIL.test(email)) fail("Invalid address.");
          if (MailServices.accounts.allIdentities.some((i) => (i.email || "").toLowerCase() === email)) {
            fail("This address is already in Thunderbird.");
          }
          const account = hostAccount();
          if (!account) fail("Thunderbird needs at least one mail account to attach the sender to.");

          const server = MailServices.outgoingServer.createServer("smtp");
          const smtp = server.QueryInterface(Ci.nsISmtpServer);
          smtp.hostname = "smtp.gmail.com";
          smtp.port = 465;
          server.socketType = Ci.nsMsgSocketType.SSL;
          server.authMethod = Ci.nsMsgAuthMethod.OAuth2;
          server.username = email;
          server.description = `Mail Merge: ${email}`;

          const identity = MailServices.accounts.createIdentity();
          identity.email = email;
          identity.fullName = String(fullName || "").trim();
          identity.smtpServerKey = server.key;
          identity.composeHtml = true;
          identity.setBoolAttribute(MARK, true);
          account.addIdentity(identity);
          Services.prefs.savePrefFile(null);
          return describe(identity);
        },

        async list() {
          return MailServices.accounts.allIdentities.filter((i) => i.getBoolAttribute(MARK)).map(describe);
        },

        // Removes the identity and its SMTP server (only ones this add-on made).
        async remove(identityId) {
          const identity = MailServices.accounts.allIdentities.find((i) => i.key === identityId);
          if (!identity || !identity.getBoolAttribute(MARK)) fail("This send-only address was not found.");
          const serverKey = identity.smtpServerKey;
          accountOf(identity)?.removeIdentity(identity);
          const stillUsed = MailServices.accounts.allIdentities.some((i) => i.smtpServerKey === serverKey);
          const server = serverKey && MailServices.outgoingServer.getServerByKey(serverKey);
          if (server && !stillUsed) MailServices.outgoingServer.deleteServer(server);
          Services.prefs.savePrefFile(null);
          return true;
        },
      },
    };
  }
};
