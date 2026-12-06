# RGCB ReConnect

A free, research-first network for alumni of the Rajiv Gandhi Centre for Biotechnology (RGCB):
PhD scholars, MSc graduates, postdocs, project staff and former scientists.

> **Independent alumni initiative.** Not operated, endorsed or funded by BRIC-RGCB.
> Do not use the institute's logo or name it as the publisher without written permission.

## What's built (Phase 1 MVP + opportunity board)

| Feature | Where |
|---|---|
| Google-only sign-in (the applicant's email is the verified Google address) | `/login` |
| Application form: role, PI, years, who can vouch, photo | `/join` |
| Applicant progress page: "2 of 3 endorsements", with a WhatsApp/share link for labmates | `/pending` |
| Endorsement queue: members vouch; auto-approved at **3 endorsements**; admins can approve or reject anytime | `/applications` |
| Profile photos compressed on the device to a 192px WebP (~5–15 KB) | join form + `/profile` |
| Lab-lineage directory: filters for program, PI, division, batch, city and country, plus full-text search | `/directory` |
| Member pages with lab lineage, ORCID, LinkedIn and mentorship badges | `/members/[id]` |
| Contact relay: the sender never sees the recipient's email | form on each member page |
| Profile editor with privacy toggle, "Reviews SOPs", "Can refer" and "Can advise on moving to…" | `/profile` |
| Opportunity and referral board: PhD, postdoc, industry, grants, collaborations | `/opportunities` |
| Installable PWA manifest | `src/app/manifest.ts` |

## Private social network

- **Personal home page** (`/home`):
  - a greeting in the member's own local time
  - birthday and "N years since you joined RGCB" banners
  - your lab family (or, for faculty, your students), your batch, and people near you
  - the batch race leaderboard
  - opportunities matching your keywords
  - "people from your lab are waiting for your vouch"
  - a profile-completeness meter
- **Feed**: shout-outs (new job, paper, grant, defence, award, throwback, lab fail), up to 6 photos or PDFs
  per post, 🎉❤️👏🧬😂🙏 reactions, and comments.
- **Birthdays**: day and month only, never the year, stored with the private contact details. Members can hide theirs.
  - "Birthdays this week" appears on the home page, with one-click **Send wishes**.
  - Wishes appear on the person's **wall** on their member page.
  - At 6 am India time, a daily job sends each birthday member a personal greeting by email and in the app (`vercel.json` cron).
- **Notifications** 🔔: reactions, comments, wishes, posts about you, endorsements, and the welcome on approval.
- **Media**: full-size files go to a private Google Drive folder through an Apps Script web app
  (see **[apps-script/README.md](apps-script/README.md)**). Thumbnails stay in the database for speed.
  The script URL and its signing secret are server-only environment variables: `MEDIA_SCRIPT_URL` and `MEDIA_SCRIPT_SECRET`.

## How people get in

1. **Sign in with Google.** Until approved, the only pages available are the application form and the progress page.
2. **Apply** with your RGCB role (program), years, PI/lab, division, names of people who can vouch, and an optional photo.
3. **Get endorsed.** Verified members see the application at `/applications`, with applicants from their own lab or batch
   listed first. Members never see an applicant's email. When the **3rd** endorsement lands, a database trigger
   approves the request and creates the profile. Endorsers can withdraw while an application is pending.
   **Admins** can approve immediately, or reject with a note. The applicant can then re-apply.
   Members can endorse **any number of applicants**, but only once per applicant.
4. **Faculty approve their own students.** Applicants pick their PI from the list of verified faculty.
   That PI's endorsement approves them instantly. A faculty member can also click **"This is my student"** on an
   applicant who didn't pick a listed supervisor (for example, because the PI joined later). Faculty can't claim an
   applicant who named a different supervisor. Every supervisor approval is recorded as "Approved by supervisor …".
5. **Faculty applications** (current or former faculty/scientists) are **never** auto-approved, because faculty
   accounts carry approval power. A moderator approves them; member endorsements are shown as supporting evidence.
   Members can't change their own role, so nobody can make themselves faculty.
6. If Resend is configured, the applicant gets a welcome email.

Bootstrapping: before any members exist, the admins approve the first members directly.
To change the threshold, edit `endorsement_threshold()` in SQL and `ENDORSEMENTS_NEEDED` in `src/lib/constants.ts`.

**Photos** are cropped and shrunk in the browser. They are stored inline as data URLs, which a database check
limits to 40 KB and to WebP or JPEG, so they get the same row-level security as the rest of the profile.
They need no storage bucket and are never public. 2,000 members use roughly 20–30 MB.

## Security

See **[SECURITY.md](SECURITY.md)** for the full threat model and the **dashboard checklist to complete before launch**.

## Privacy model (enforced in Postgres, not just the UI)

- `profiles`: only **verified** members, moderators and the owner can read them.
  Anonymous visitors and people still waiting for approval see nothing.
- `profile_contacts`: emails are kept in a separate table that only the owner and moderators can read.
  Other members see an email only if its owner chose **Show my email**.
- `pending_applications()`: verified members see applications without the email. Admins also see the email.
- Endorsements can be added only by verified members, never for oneself, and only while the application is pending.
  Approval functions cannot be called directly by members.
- A trigger stops members from changing their own `status` or ownership.
- Moderator approval goes through `review_join_request()`, which only admins can call.

These rules were tested against Postgres 16 in these cases: an unverified user, a verified member,
a moderator, an anonymous visitor, an attempt to raise one's own status, and a duplicate request.

## Zero-cost setup (about 30 minutes)

1. **Supabase** (free tier): create a project, then run **`supabase/setup_all.sql`** in the SQL Editor (all migrations in one transaction, including the list of 70 current and former RGCB scientists for the PI / Lab picker). Upgrading an existing database? Run only the migrations you have not run yet, in order. Admins maintain the scientist list under **Admin → Scientists**.
   For later updates, run only the new numbered files in `supabase/migrations/`.
2. **Auth**: under Supabase → Authentication → Providers, enable **Google** using an OAuth client from Google Cloud Console.
   Turn the Email provider **off**.
   Add `https://YOUR-DOMAIN/auth/callback` to the redirect URLs.
3. **Make yourself the first super admin**: sign in once, then run this in SQL (it's the only admin step that needs SQL):
   `insert into admins (user_id, role) select id, 'super_admin' from auth.users where email = 'you@example.org';`
   After that, manage everyone from **Admin → Admins** in the app.
4. **Env vars**: copy `.env.example` to `.env.local` and fill it in. Put the same values in Vercel or Cloudflare.
5. **Email relay** (optional): create a free Resend account, verify a sending domain, and set `RESEND_API_KEY`
   and `RELAY_FROM_EMAIL`. Without these, messages are saved and moderators can forward them.
6. **Media** (optional): set up the Drive backend by following `apps-script/README.md`. Without it, posts work as text only.
7. **Birthday job**: set `CRON_SECRET` in Vercel to a long random string (`openssl rand -hex 32`). Vercel calls
   `/api/cron/daily` every day at 6 am India time.
8. **Deploy**: push to GitHub and import the repo into Vercel (Hobby plan, free).

```bash
npm install
npm run dev        # http://localhost:3000
```

## Google sign-in: setup & troubleshooting

The Google **Client ID and Client Secret go only in the Supabase dashboard**, never in this code, in Vercel or in Git.

**Google Cloud Console** (APIs & Services):
1. **Credentials → OAuth client (Web application) → Authorized redirect URIs**: add exactly
   `https://<your-project-ref>.supabase.co/auth/v1/callback`. This is the *Supabase* URL, not your app's.
2. **Authorized JavaScript origins**: add your app's URL, for example `https://rgcbreconnect.vercel.app`.
3. **OAuth consent screen**: set the app name to *RGCB ReConnect* and add a support email. Set **Publishing status to "In production"**.
   In "Testing" mode, only listed test users can sign in. Everyone else gets *"Access blocked"*.
   The basic `email`/`profile` scopes don't need Google verification.

**Supabase** (Authentication):
4. **Providers → Google**: turn it on and paste the Client ID and Client Secret. Save.
5. **URL Configuration**: set **Site URL** to your app URL. Add `https://<your-app>/auth/callback` (and
   `http://localhost:3000/auth/callback` for development) under **Redirect URLs**.

**Vercel**: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` must be set. Redeploy after changing them.

| What you see | Fix |
|---|---|
| "provider is not enabled" | Step 4 |
| Google page says `redirect_uri_mismatch` | Step 1: the URI must be the Supabase callback, exactly |
| "Access blocked: … has not completed the Google verification process" / only some people can log in | Step 3: publish the consent screen |
| You land back on the home page or localhost without being signed in | Step 5: Site URL and Redirect URLs |
| "Sign-in started in a different browser or tab" | Start and finish sign-in in the same browser |

The login page now shows the exact error Google or Supabase returned, so you can match it to this table.

## Seeding a roster (optional)

You don't need this with the application workflow. It's useful only if you have a reliable public list to show as
"not yet joined" entries in the directory.

```bash
NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  node scripts/import-roster.mjs supabase/seed/roster.csv
```
Columns: `full_name, program, batch_year, end_year, pi_name, division`
(see `supabase/seed/roster_template.csv`). `program` is one of
`phd, msc, postdoc, project_fellow, faculty, staff, other`.

**Seed only information that is already public, and never contact details.** Seeded records are visible
only to verified members. Honour any request to remove a record: in SQL, run `delete from profiles where id = '…'`.

## Notes

- **Admin levels**: there are two.
  - **Super admin**: everything an admin can do, plus adding admins, removing them, and promoting them to super admin.
  - **Admin**: approve or reject applications, suspend or reinstate members, change a member's role
    (for example, to faculty), and remove posts and comments.

  Admins can't suspend or change the role of another admin. There is always at least one super admin.
  Every admin action, including auto-approvals, is recorded in an append-only audit log at **Admin → Audit log**.
- **ORCID login**: Supabase has no built-in ORCID provider, so ORCID iDs are stored as a profile field and
  linked to orcid.org. Real ORCID OAuth could come later through a custom OIDC flow.
- **Free-tier headroom**: Supabase free allows a 500 MB database and 50k monthly active users. That is far beyond a
  few thousand alumni. Free projects pause after a week with no activity; any visit or a weekly cron ping keeps them awake.

## Roadmap

- **Next**: coffee roulette, "I'm in town" alerts, weekly trivia, the lab family tree visual, and a bio-art contest
  (see the engagement plan).
- **Phase 2**: global alumni map (lat/long columns already exist; use Leaflet with OpenStreetMap tiles, which are free),
  a reagent/protocol exchange (same pattern as `opportunities`), and a monthly email digest
  (Supabase scheduled function + Resend).
- **Phase 3**: virtual seminar sign-ups, regional chapters (Bengaluru, North America, Europe), reunions,
  profile photos (Supabase Storage).
