# RGCB ReConnect

A free, research-first network for alumni of the Rajiv Gandhi Centre for Biotechnology (RGCB):
PhD scholars, MSc graduates, postdocs, project staff and former scientists.

> **Independent alumni initiative.** Not operated, endorsed or funded by BRIC-RGCB.
> Do not use the institute's logo or name it as the publisher without written permission.

## What's built (Phase 1 MVP + opportunity board)

| Feature | Where |
|---|---|
| Google + email magic-link sign-in | `/login` |
| Claim a pre-seeded roster record, or apply to join | `/join` → `/pending` |
| Moderator verification queue | `/admin` |
| Lab-lineage directory: filters for program, PI, division, batch, city and country, plus full-text search | `/directory` |
| Member pages with lab lineage, ORCID, LinkedIn and mentorship badges | `/members/[id]` |
| Contact relay: the sender never sees the recipient's email | form on each member page |
| Profile editor with privacy toggle, "Reviews SOPs", "Can refer" and "Can advise on moving to…" | `/profile` |
| Opportunity and referral board: PhD, postdoc, industry, grants, collaborations | `/opportunities` |
| Installable PWA manifest | `src/app/manifest.ts` |

## Privacy model (enforced in Postgres, not just the UI)

- `profiles`: only **verified** members, moderators and the owner can read them.
  Anonymous visitors and people still waiting for approval see nothing.
- `profile_contacts`: emails are kept in a separate table that only the owner and moderators can read.
  Other members see an email only if its owner chose **Show my email**.
- `search_roster()`: the only way an unverified user can see any data. It returns just the name,
  program, batch and PI of **unclaimed** records, needs a query of at least 3 characters, and gives at most 15 results.
- A trigger stops members from changing their own `status` or ownership.
- Moderator approval goes through `review_join_request()`, which only admins can call.

These rules were tested against Postgres 16 in these cases: an unverified user, a verified member,
a moderator, an anonymous visitor, an attempt to raise one's own status, and a duplicate request.

## Zero-cost setup (about 30 minutes)

1. **Supabase** (free tier): create a project, then run
   `supabase/migrations/0001_init.sql` in the SQL editor.
2. **Auth**: under Supabase → Authentication → Providers, turn on Email and Google.
   Add `https://YOUR-DOMAIN/auth/callback` to the redirect URLs.
3. **Make yourself a moderator**: sign in once, then run this in SQL:
   `insert into admins (user_id) select id from auth.users where email = 'you@example.org';`
4. **Env vars**: copy `.env.example` to `.env.local` and fill it in. Put the same values in Vercel or Cloudflare.
5. **Email relay** (optional): create a free Resend account, verify a sending domain, and set `RESEND_API_KEY`
   and `RELAY_FROM_EMAIL`. Without these, messages are saved and moderators can forward them.
6. **Deploy**: push to GitHub and import the repo into Vercel (Hobby plan, free).

```bash
npm install
npm run dev        # http://localhost:3000
```

## Seeding the roster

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

- **ORCID login**: Supabase has no built-in ORCID provider, so ORCID iDs are stored as a profile field and
  linked to orcid.org. Real ORCID OAuth could come later through a custom OIDC flow.
- **Free-tier headroom**: Supabase free allows a 500 MB database and 50k monthly active users. That is far beyond a
  few thousand alumni. Free projects pause after a week with no activity; any visit or a weekly cron ping keeps them awake.

## Roadmap

- **Phase 2**: global alumni map (lat/long columns already exist; use Leaflet with OpenStreetMap tiles, which are free),
  a reagent/protocol exchange (same pattern as `opportunities`), and a monthly email digest
  (Supabase scheduled function + Resend).
- **Phase 3**: virtual seminar sign-ups, regional chapters (Bengaluru, North America, Europe), reunions,
  profile photos (Supabase Storage).
