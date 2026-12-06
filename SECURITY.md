# Security model & deployment checklist

RGCB ReConnect holds personal data (names, careers, photos, emails) about real people, so it is built
on the assumption that **an attacker can call the database API directly** with the public anon key.
Every rule below is enforced in Postgres, not just in the web app.

## What's protected and how

| Threat | Protection | Where |
|---|---|---|
| Scraping member data | Row-level security: only verified members, moderators and the owner can read profiles. Anonymous visitors and applicants see nothing. | `0001` |
| Harvesting emails | Emails live in a separate locked table. Members never see them unless the owner opts in. Messages go through a server-side relay. | `0001` |
| Fake applicant email | The application's email and user ID are always overwritten with the signed-in Google account's. | `0004` |
| Taking over someone's listing | Applicants can't attach themselves to an existing record. | `0004` |
| Self-promotion to member, faculty or admin | A trigger blocks users from changing status, role, ownership or ID. Approval functions check `is_admin()` and `is_faculty()`. `admins` has no write policy. | `0001`, `0003`, `0004` |
| Rogue or compromised admin | There are two levels. Only super admins change the admin list, and there's always at least one super admin. Admins can't act against other admins. Every action goes to the append-only `admin_audit` table, which no one can edit through the API. | `0006` |
| Endorsement abuse | Verified members only, once per applicant, never for oneself, only while pending. Faculty applications are never auto-approved. Faculty can't claim another supervisor's student. | `0002`, `0003` |
| Stored XSS | React escapes all output, and no raw HTML is rendered. Links must be `http(s)://` (DB check). Photos must be WebP/JPEG data URLs of 40 KB or less (DB check). There's also a strict nonce-based Content-Security-Policy. | `0004`, `src/lib/security.ts` |
| Clickjacking, sniffing, downgrade | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, HSTS, strict referrer policy. | `next.config.ts`, middleware |
| Open redirect after sign-in | `safeNext()` allows only same-site paths. | `src/lib/security.ts` |
| CSRF | Next.js server actions verify the request's Origin. Sign-out rejects cross-site posts. | built-in, `auth/signout` |
| Flooding and spam | Daily limits in the DB: 10 messages, 10 posts, 5 applications, 50 endorsements per user. | `0004` |
| Oversized payloads | Length limits on every free-text field. | `0004` |
| Leaking internals | Database errors are logged on the server. Users see generic messages. | `src/app/actions.ts` |
| Service key exposure | `SUPABASE_SERVICE_ROLE_KEY` is only imported in `server-only` modules and is never `NEXT_PUBLIC_`. | `src/lib/supabase/admin.ts` |
| Session forgery | The server always validates sessions with `auth.getUser()`, never by trusting the cookie. | middleware, `lib/auth.ts` |
| Vulnerable dependencies | `npm audit` showed 0 known vulnerabilities (Dec 2026). Dependabot opens weekly update PRs. | `.github/dependabot.yml` |
| Member-only media in Google Drive | The browser never calls Apps Script. The server checks membership, then sends an HMAC-signed request that expires in 5 minutes and is single-use. The script only touches its own private folder and verifies a SHA-256 checksum. Uploads are capped at 4 MB, and the real file type is checked from its bytes against an allowlist (no SVG/HTML). Files are served with `nosniff`, a sandboxed CSP, and PDFs as downloads. | `apps-script/Code.gs`, `src/lib/media.ts`, `src/app/api/media` |
| Secrets for media and cron | `MEDIA_SCRIPT_URL`, `MEDIA_SCRIPT_SECRET` and `CRON_SECRET` exist only in Vercel and Apps Script settings, never in code. The cron route compares its secret in constant time. | `.env.example`, `src/app/api/cron` |
| Birthdays | Day and month only, in the owner-only table. Others see them only through `upcoming_birthdays()`, and only if the owner allows it. | `0005` |
| Social spam | Daily caps in the DB: 20 posts, 100 comments, 300 reactions and 30 uploads per member. Fixed emoji set. Authors and moderators can delete posts, and post authors can delete comments on their posts. | `0005`, `/api/media` |
| Right to erasure (India DPDP Act) | **Delete my account** on the profile page removes the profile, photo, contacts, applications, endorsements, posts and messages. | `/profile` |

## One-time dashboard settings (do these before launch)

These can't be set from code. The most likely real-world breach is a stolen **admin login**, not a code bug.

**Accounts**
- [ ] Turn on **2-factor authentication** for every account that controls the app: GitHub, Vercel, Supabase,
      Google (Cloud Console and the admins' own Google accounts) and Resend.

**Supabase**
- [ ] Authentication → Providers: **Google on, Email off**.
- [ ] Authentication → URL Configuration: set **Site URL** to your production domain. Under Redirect URLs, list
      only `https://YOUR-DOMAIN/auth/callback` (and `http://localhost:3000/auth/callback` for development). No wildcards.
- [ ] Project Settings → API: expose only the `public` schema (the default).
- [ ] Open **Advisors → Security Advisor** and resolve anything it flags.
- [ ] Back up regularly: the free plan doesn't include point-in-time recovery, so take a periodic `supabase db dump`
      and store it somewhere private.
- [ ] Keep the admin team small. Review it, and the audit log, under **Admin** in the app every month.

**Vercel**
- [ ] Put `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `MEDIA_SCRIPT_URL`, `MEDIA_SCRIPT_SECRET` and `CRON_SECRET` under **Production** only, so preview deployments don't get them.
- [ ] Turn on **Deployment Protection** for preview deployments.

**Google Drive**
- [ ] Never share the media folder, by link or with people. The Apps Script reads it as you.

**If a key ever leaks** (for example, it gets committed or pasted into chat): roll it in Supabase under Settings → API,
update it in Vercel, and redeploy.

## Known, accepted trade-offs
- Supabase's auth cookie is readable by page scripts, because the browser client needs it. The strict CSP is
  the main defence against script injection.
- Any signed-in Google user can see the **names** of verified faculty, so applicants can pick their supervisor.
- The rate limits are per account. Someone with many Google accounts can still apply many times, but each
  application still needs real endorsements.

## Reporting a vulnerability
Email the maintainers privately rather than opening a public issue.
