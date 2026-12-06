# Google Drive media backend (Apps Script)

Full-size photos and PDFs are stored in a **private folder in your Google Drive** (15 GB free).
Small thumbnails stay in the database, so the feed loads fast.

```
Browser ──upload/view──▶ ReConnect server (checks the member is verified)
                               │  signed request (HMAC, expires in 5 min, single use)
                               ▼
                   Apps Script web app ──▶ private Drive folder
```

The browser never sees the script URL or the secret.

## Setup (about 10 minutes)

1. In Google Drive, create a folder named, for example, `RGCB ReConnect media`. Copy its ID from the URL
   (`drive.google.com/drive/folders/<THIS PART>`). **Don't share the folder.**
2. Go to https://script.google.com → **New project**. Paste in `Code.gs` from this folder.
3. Generate a secret on your computer: `openssl rand -hex 32`. Any random string of 32+ characters works.
4. **Project Settings → Script properties**. Add:
   - `SHARED_SECRET`: the secret from step 3
   - `FOLDER_ID`: the folder ID from step 1
5. **Deploy → New deployment → Web app**. Set *Execute as*: **Me**, and *Who has access*: **Anyone**.
   Authorize when asked. Copy the **Web app URL** (it ends in `/exec`).
6. In **Vercel → Project → Settings → Environment Variables** (Production), add:
   - `MEDIA_SCRIPT_URL`: the `/exec` URL
   - `MEDIA_SCRIPT_SECRET`: the same secret as step 3

   Then redeploy.

Keep the URL and the secret out of the code, out of GitHub, and out of chat. Only Vercel and Apps Script should hold them.

**Why "Anyone" access is safe here:** the script refuses every request without a valid signature made
with the secret. It only reads or deletes files inside that one folder.

**Rotating the secret:** change it in Script properties and in Vercel at the same time, then redeploy.
**Updating the script:** Deploy → Manage deployments → Edit → New version. The URL stays the same.

Limits: 4 MB per file, because Vercel caps requests at 4.5 MB. Photos are shrunk in the browser first, so
they're usually well under 1 MB. For videos, share a YouTube or Drive link in the post instead.
