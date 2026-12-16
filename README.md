# Daylist

Daylist is a personal task app built with React, TypeScript, Node.js 24, and SQLite. The server runs as a single container. The Windows desktop client and web app use the same server and accounts.

## Try the demo

Run `npm ci` and `npm run dev`, then open `http://localhost:3000`. Demo tasks and settings are in memory and reset when the process stops. The demo shares one sample account across visitors and is intended for local evaluation.

## Deploy to the office server

1. Copy `.env.example` to `.env`. You can set `DAYLIST_SIGNUP_DOMAINS` to a comma-separated list such as `example.com,example.org` to restrict new accounts to those email domains.
2. Run `docker compose up -d --build` on the server. Compose stores the database in the `daylist-data` volume. Keep a backup using SQLite’s backup command or a volume snapshot while the container is stopped.
3. Put an HTTPS reverse proxy in front of `127.0.0.1:3000` and keep `DAYLIST_SECURE_COOKIE=1`. For no-VPN access, put the colleague-facing app behind your company access gateway. Publish the separate Jira webhook route as described below.
4. Colleagues open the Daylist address in a browser or enter it in the Windows app. On the sign-in screen they select **Create an account** and choose a password. They get a private Inbox and are signed in immediately.

Passwords for self-service signup must contain 12 to 128 characters and include an uppercase letter, a lowercase letter, a number, and a symbol. Signup validates the email format, uniqueness, and any configured domain. Use the company access gateway to control who can reach the signup screen.

The regular server can start with an empty database. `DAYLIST_ADMIN_EMAIL` and `DAYLIST_ADMIN_PASSWORD` are optional for a legacy shared Jira webhook deployment. Existing accounts, data, and passwords carry over.

### Test signup locally on Windows

Run these commands in PowerShell from the project folder. This starts the regular server with a separate test database. Open `http://127.0.0.1:3001` and select **Create an account**.

```powershell
$env:DAYLIST_DEMO = '0'
$env:DAYLIST_DB = Join-Path $env:TEMP ("daylist-signup-test-" + [guid]::NewGuid().ToString() + ".sqlite")
$env:DAYLIST_SECURE_COOKIE = '0'
npm run build
npm start -- --host 127.0.0.1 --port 3001
```

Under **Settings → Sound**, turn task-completion sounds on or off, choose a sound, and preview it. Daylist saves your choice to your account.

### Share a list

On the regular server, right-click one of your lists and choose **Share list**, or use the button on the list page. Enter the email address of another Daylist account on the same server and choose **Viewer** or **Editor**. The invitation appears under **List invitations** in the recipient’s sidebar. Accepting it adds the list under **Shared with me**.

Viewers can read the entire list, including task notes and steps. Editors can also add tasks, edit them, and mark them complete. The owner can change a person’s role or remove their access from **Share list**.

### Task details

Click a task to open its details beside the task list on wide screens. On a narrow window, the details open as a drawer. Add checklist steps, tick them off, or edit and remove them. Steps save as you go, and the task row shows their completion count. Format **Notes** with bold, italics, underlining, lists, and links, then choose **Save task**. Select **+** by the quick-add field to open the full sidebar for a new task. **Upcoming** groups dated tasks into Today, Tomorrow, each populated date through one week out, and Later. Use **Jira issue key** to change the badge on the task row. The displayed key is separate from the imported issue link and duplicate detection.

### Background themes

Open **Settings → Appearance** and choose a theme. Daylist saves the setting to your account, so it follows you between the browser and the Windows app.

## Install the Windows desktop client

1. Run `Daylist-Setup-x64.exe` on 64-bit Windows 10 or 11. The installer installs for the current Windows user. It is unsigned. The client uses .NET Framework 4.8 and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. Enter the HTTPS address of the updated Daylist server. For the demo, start `npm run dev` from the updated source and use `http://localhost:3000`.
3. Right-click the running Daylist icon in the taskbar and select **Pin to taskbar**. The badge shows the number of open tasks due today and clears at zero. Keep Daylist running, minimized if you prefer, to receive updates. The client stores its server address and browser session in the local Windows profile. Tasks live on the selected server.

You can also install Daylist from Microsoft Edge using **Settings and more → Apps → Install this site as an app**. Badge display in the web app depends on browser and taskbar support.

The desktop project is in `desktop/`. Build it on Windows with `dotnet build desktop/Daylist.Desktop.csproj -c Release`. To package your own installer, stage the built executable, its WebView2 managed assemblies, the x64 WebView2 loader, and the SDK license and notice files. Run NSIS on `desktop/installer.nsi` with `APP_SOURCE` pointing to the staging directory.

## Use personal Jira webhooks

Each colleague opens **Settings → Personal Jira webhooks** and selects **Add webhook**. Name the webhook, choose its destination list, and share the URL privately with your Jira administrator. You can create another URL for any other list and save a separate mapping for each webhook. The URL itself authorizes task creation for that one Daylist account. It works while the user is signed out. Use **Replace URL** on a selected webhook to revoke that URL and create a new one, then update Jira with the replacement. To reroute future tasks, choose a different **Destination list** and save the mapping. Use **Create list** beside the dropdown if you need a new list. Use **Delete webhook** to revoke its URL and keep previously imported tasks. Existing personal URLs and mappings carry over on upgrade.

Choose a destination list and optionally prefix the title with the issue key. The defaults import Jira’s summary, due date, issue key, issue link, and description. Set **Notes** to `issue.url` to put the link in Notes, as in a Power Automate **Body Content** field. Daylist can build the issue link from `issue.self` and `issue.key` when Jira omits `issue.url`. Jira rich-text descriptions from Atlassian Document Format or HTML retain supported formatting, including lists, links, emphasis, and hex or RGB text colors. If your payload includes rendered HTML, set **Notes** to its JSON path, such as `issue.renderedFields.description`. Imported Notes are limited to 10,000 text characters. Longer formatted descriptions may be imported as truncated plain text.

Use **Test mapping** to preview a standard Jira payload or paste your own sample. Save the mapping before sending a live request. Optional mappings can be cleared. Daylist uses the issue ID or key to recognize repeat deliveries on each webhook. To create a task on every delivery, enable **Allow duplicate issues** and save the mapping. To import the same issue once more, add `?allowDuplicate=1` to the webhook URL for that request. This query option also works with the legacy shared webhook.

### Add the webhook in Jira Cloud

1. Ask your network administrator for an approved HTTPS origin on port **443** that forwards `/api/integrations/jira/personal/` to Daylist. Set `DAYLIST_JIRA_WEBHOOK_ORIGIN` to that origin if Daylist users normally open an internal address. Exclude these secret URLs from proxy access logs. Jira Cloud cannot reach the `localhost` address on your PC.
2. In **Jira Settings → System → Webhooks**, create one webhook for the recipient and paste their URL. Select **Issue created** or the relevant issue event, and keep the request body enabled. Set a JQL filter that matches the issues intended for that person. Each webhook sends matching issues to the account that owns its URL. [Jira Cloud webhook documentation](https://developer.atlassian.com/cloud/jira/platform/webhooks/)
3. If you already use Jira Automation instead, use **Send web request**, select **POST** and **Work item data (Jira format)** as the body, and paste the recipient’s personal URL. [Default Jira Automation payload](https://support.atlassian.com/cloud-automation/docs/issue-data-jira-format-payload-for-send-web-request-action/)
4. Trigger a test issue, then use **Refresh status** under **Settings → Personal Jira webhooks**. A new task returns `201`. With duplicate issues disabled, a repeat delivery returns `200` with `created: false`. Use the recipient’s board to confirm the destination and mapped fields.

A proxy HTML `403` points to the network route or Jira restrictions. Daylist returns JSON `404` for an invalid or replaced webhook URL and JSON `400` for a payload that fails validation.

Existing shared webhook deployments can keep using `/api/integrations/jira/tasks` with their configured `DAYLIST_JIRA_TOKEN` during migration. Switch each Jira rule to the appropriate personal URL and remove the server token when the migration is complete.

### Test locally in PowerShell

Start the demo with `npm run dev`, add a personal webhook in Settings, and copy its URL. In another PowerShell window:

```powershell
$webhookUrl = Read-Host 'Paste your Daylist webhook URL'
$issueId = [guid]::NewGuid().ToString()
$payload = @{
    issue = @{
        id = $issueId
        self = 'https://example.atlassian.net/rest/api/2/issue/10042'
        key = 'OPS-142'
        fields = @{
            summary = 'Test the Jira webhook'
            duedate = Get-Date -Format 'yyyy-MM-dd'
            description = 'This description should appear in Notes.'
        }
    }
} | ConvertTo-Json -Depth 6

1..2 | ForEach-Object {
    Invoke-RestMethod -Method Post -Uri $webhookUrl -ContentType 'application/json' -Body $payload
}
```

Check the destination list and open the task to see its Notes and Jira link. The second request should return `created: False`.
