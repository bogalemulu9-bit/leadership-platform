# Outlook mail with "Sign in with Microsoft" (for the bank's IT)

This lets leaders connect their **own** Outlook / Microsoft 365 mailbox to the Bank Leadership app by signing in on Microsoft's page, with the bank's usual MFA. Nobody types a mailbox password into the app, and the app never stores one.

What the app can do with it: read and send mail **for the person who signed in only**, over IMAP and SMTP (Exchange Online). It cannot read anyone else's mailbox, the directory or files. It keeps an encrypted refresh token per person; IT can end it at any time (see "Stopping access").

The Email module stays off for a bank until the platform's Super Admin switches it on. Do these steps first.

## What you need

- A Global Administrator or Application Administrator for the bank's Microsoft Entra tenant (for admin consent).
- An Exchange administrator (if IMAP or SMTP AUTH is switched off in the bank).
- The **redirect URI** from the app: Bank Admin > Settings > SMS and Telegram > *Microsoft 365 (Outlook) sign-in*. It looks like `https://leaders.yourbank.com/api/v1/hooks/microsoft/callback`.

## 1. Register the app

1. Open the Microsoft Entra admin center > **Identity > Applications > App registrations > New registration**.
2. Name: `Bank Leadership Platform`.
3. Supported account types: **Accounts in this organizational directory only** (single tenant).
4. Redirect URI: platform **Web**, then paste the redirect URI from the app. Register.
5. On the app's **Overview** page, copy the **Application (client) ID** and the **Directory (tenant) ID**.

## 2. Create a client secret

1. **Certificates & secrets > Client secrets > New client secret**. Choose an expiry (for example 24 months) and note the date in your calendar.
2. Copy the secret **Value** at once (not the Secret ID). It is shown only once.

When it expires, people can no longer connect and the app asks them to sign in again. Create a new secret and give it to the Bank Admin before the old one expires.

## 3. Permissions and admin consent

1. **API permissions > Add a permission > Microsoft Graph > Delegated permissions**. Add:
   - `IMAP.AccessAsUser.All`
   - `SMTP.Send`
   - `offline_access`, `openid`, `email`, `profile` (usually already there with `User.Read`)
2. Press **Grant admin consent for (your bank)**. Without it, users see "Need admin approval".

These are *delegated* permissions: the app acts only as the person who signed in, never on its own.

## 4. Make sure IMAP and SMTP AUTH are allowed for the pilot mailboxes

In Exchange Online PowerShell (for each pilot user, or use a group):

```powershell
Set-CASMailbox -Identity director@yourbank.com -ImapEnabled $true -SmtpClientAuthenticationDisabled $false
Get-CASMailbox -Identity director@yourbank.com | Format-List ImapEnabled,SmtpClientAuthenticationDisabled
```

If the tenant blocks SMTP AUTH for everyone (`Get-TransportConfig | fl SmtpClientAuthenticationDisabled` is `True`), the per-mailbox setting above allows it for these users only.

**Conditional Access**: sign-in happens in the person's phone browser, but the mail connection itself comes from the platform server. If a policy allows Exchange access only from the bank's network, add the server's public IP address as a trusted named location for this app, or the mailbox will connect and then fail to sync.

## 5. Give three values to the Bank Admin

The Bank Admin enters them in the app (Settings > SMS and Telegram > *Microsoft 365 (Outlook) sign-in*):

- Directory (tenant) ID
- Application (client) ID
- Client secret value

Send the secret privately (in person or through the bank's password manager), not in a chat group. The app stores it encrypted and never shows it again (only the last 4 characters).

## 6. Try it

1. The Super Admin switches on the Email module for the bank.
2. A pilot user opens **Messages > Email > Connect my mailbox > Sign in with Microsoft**, signs in on Microsoft's page and approves.
3. The page says *Mailbox connected*; the inbox appears in the app. A sent test mail also appears in Outlook's *Sent Items*.

Common messages:

- *AADSTS65001 / Need admin approval*: admin consent was not granted (step 3).
- *AADSTS50011 / redirect URI mismatch*: the redirect URI in Entra is not exactly the one shown in the app (step 1).
- *Could not sign in to the mail server (IMAP)*: IMAP is off for that mailbox, or Conditional Access blocks the server (step 4).
- *Your Microsoft sign-in has ended*: the person's password changed, the secret expired, or IT revoked the session. They press *Sign in with Microsoft again*.

## Stopping access

- One person: they press *Disconnect* in the app, or IT revokes their sessions (Entra > Users > the user > *Revoke sessions*).
- Everyone: the Bank Admin presses *Switch off* in the app, or IT disables the app registration (Enterprise applications > Bank Leadership Platform > Properties > *Enabled for users to sign in* = No).
