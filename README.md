# ZS Tech Client Portal — V1

Private client portal for ZS Tech at `my.zstech.space`.

- Client portal: `/`
- Admin panel: `/admin/`
- Frontend: static HTML/CSS/vanilla JS on GitHub Pages
- Backend: Supabase (Postgres, Auth, Realtime, Storage)
- Invoices: private Supabase Storage files uploaded by admin, plus generated PDFs
- Payments: UPI QR only. **No Stripe, no card payments in this portal.**

## What is already in this repo

- `supabase/migrations/0001_init.sql` — tables, indexes, RLS policies, storage policies, realtime, RPCs
- `supabase/migrations/0002_admin_tools.sql` - leads, projects, social posts, website content, invoice generator fields, business settings and security events
- `supabase/migrations/0003_invoice_files.sql` - private invoice storage bucket, uploaded file paths and 50%/100% payment stage
- `supabase/migrations/0004_invoice_projects.sql` - links invoices to projects so each project shows its invoices
- `supabase/migrations/0005_invoice_due_amount.sql` - due amount shown with a UPI pay button
- `supabase/migrations/0006_force_logout.sql` / `0007_profile_realtime.sql` - admin-forced client logout and realtime
- `supabase/migrations/0008_project_service_link.sql` - links projects to client services so progress stays in sync
- `supabase/migrations/0010_calendar_videos.sql` - delivered calendar videos and Instagram captions (the app also keeps a JSON fallback in `admin_note` until this migration is run)
- `supabase/migrations/0011_client_calendar_post_edit.sql` - allows clients to edit calendar post title and Instagram caption from the delivered-video viewer
- `supabase/migrations/0012_security_hardening.sql` - hardens profile-field protection, private settings access, and signup metadata handling
- `supabase/migrations/0013_client_calendar_video_upload.sql` - legacy single client-upload columns (superseded by 0014)
- `supabase/migrations/0014_client_calendar_video_uploads.sql` - lets clients upload multiple calendar videos (max 15 per post) for admin review/download
- `supabase/migrations/0015_caller_role.sql` - adds the `caller` role: leads-only access, with updates limited to status, follow-up date and notes
- `supabase/migrations/0016_team_chat.sql` - direct messages between the admin and the caller (the caller's Messages panel and the admin's Caller chat screen)
- `supabase/functions/admin-create-client/index.ts` — admin-only Edge Function for creating client logins
- `supabase/functions/admin-delete-client/index.ts` — admin-only Edge Function for deleting a client login and portal data
- `src/admin.js` + `src/admin-assistant.js` + `src/admin-chatbot.js` — the full admin panel and the local “Ask admin” assistant
- `src/exporters.js` — Excel workbook, JSON backup and invoice PDF generator
- `scripts/build.mjs` — builds `dist/` and injects the public Supabase config at deploy time
- `scripts/seed.mjs` — creates the admin and demo accounts plus demo projects, invoices, calendar, chat, feedback, referrals, leads, projects, social posts and website content
- `.github/workflows/deploy.yml` — GitHub Pages deployment

## Admin panel

`https://my.zstech.space/admin/` is the only admin panel. The old demo admin under `zstech.space/admin` is removed and only redirects to the new panel.

- Overview: revenue chart, paid this month, outstanding, total invoiced, counts, deadlines, new leads and recent messages
- Clients: create, search, full CRM profile, edit, delete, client detail with projects, invoices and outstanding money
- Leads: add/edit/delete, services, source, status, follow-up date, notes, quote tier, WhatsApp link
- Projects: client, services, budget, quote tier, dates, description, status, progress, filters, overdue highlight
- Services, calendar, invoices, chat inbox, queries, feedback, referrals and expiries
- Invoices: upload a PDF/image from your computer or build one from line items; 50% advance, 50% final or 100% paid; draft/sent/paid/overdue; edit/delete, mark paid, PDF download and print; each invoice row has a quick upload icon
- Projects show the invoices linked to that project, with billed and due totals; invoices can be linked to a project from the invoice form
- Project progress/status syncs to the linked service on the client dashboard, and service edits sync back to the project
- Social: platform, date, status and “Open Postiz”
- Website content: edit services, testimonials and FAQs, hide/show, export JSON
- Exports: one Excel workbook with Clients, Invoices, Invoice Items and Summary; JSON backup and restore
- Security: device name, session expiry, login events, failed attempts on this device, sign out other devices, 2FA guidance, send a client password reset email, set a temporary client password, and log a client out of every device
- Settings: business, GSTIN, invoice prefix/number, bank details, terms, quote pricing, Postiz URL, WhatsApp, Cloudinary (UPI QR) and UPI QR
- “Ask admin” bot: local rules only, confirms before saving, undo, clear chat and an Open link after each record is created

## Leads desk (caller role)

A second role, `caller`, is made for someone who only calls leads. After signing in at `/admin/` they get a leads-only workspace: lead cards with call / WhatsApp / email buttons, a "follow-up due" count, search and status filters, and one lead form where they can change **status**, **follow-up date** and **call notes** (with quick note buttons). They cannot open any other admin section, create or delete leads, or edit company, phone, email, services, quote or budget.

The admin sees their changes in the normal Leads section; both panels refresh live through Supabase Realtime.

The caller also has a **Messages** panel to talk to the owner directly. Run `0016_team_chat.sql`, then the admin reads and replies from the **Caller chat** section in the admin panel. Messages arrive live on both sides.

To give someone this access:

1. Run `0015_caller_role.sql` and `0016_team_chat.sql` in the Supabase SQL editor.
2. Create the login in **Authentication → Users → Add user** (email + password).
3. Open **Table editor → profiles**, find that user and set `role` to `caller`.

The caller can now sign in at `https://my.zstech.space/admin/` and only the leads desk is available. Setting the role back to `client` or `admin` changes what they see on their next sign-in.

## 1. Create the Supabase project

1. Go to <https://supabase.com/dashboard> and create a free project.
2. Pick a region close to India (Mumbai/Singapore).
3. Save the database password somewhere safe.
4. Open **Project Settings → API** and copy:
   - Project URL
   - `anon public` key
   - `service_role` key (keep this secret)

## 2. Run the database migration

Open **SQL Editor** in Supabase and run the full contents of both files, in order:

```text
supabase/migrations/0001_init.sql
supabase/migrations/0002_admin_tools.sql
```

Or use the Supabase CLI:

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

## 3. Create `.env.local`

Copy `.env.example` to `.env.local` and fill in:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY

ADMIN_EMAIL=your-owner-email@example.com
ADMIN_TEMP_PASSWORD=choose-a-temporary-password
DEMO_TEMP_PASSWORD=choose-a-temporary-password
```

Never commit `.env.local`.

## 4. Seed the demo accounts

```bash
npm install
npm run seed
```

This creates:

- Admin: `ADMIN_EMAIL`
- Glow by Parveen: `glowbyparveen@zstech.space`
- Blue Miror: `bluemiror@zstech.space`

Both demo clients must change their temporary password on first login.

## 5. Deploy the Edge Functions

```bash
supabase functions deploy admin-create-client
supabase functions deploy admin-delete-client
```

The functions use the automatically available `SUPABASE_SERVICE_ROLE_KEY` inside Supabase. Do not put that key in the frontend.

## 6. Deploy the frontend

Add these GitHub Actions secrets:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Push to `main`. The workflow builds `dist/` and deploys it to GitHub Pages.

Local preview:

```bash
npm install
npm run build
npx serve dist
```

## 7. Custom domain

At Spaceship DNS, add:

| Type | Host | Value |
|---|---|---|
| CNAME | `my` | `zeeshanshaikh95.github.io` |

Then set the custom domain to `my.zstech.space` in GitHub Pages and enable **Enforce HTTPS**.

## 8. Invoice files and Cloudinary

Invoice PDFs and images are uploaded from the admin to the private Supabase Storage bucket `invoices`. The bucket is not public. Admins can read every invoice file; a client can only create a signed link for files inside their own `client_id` folder. No Cloudinary URL is needed for invoices.

Cloudinary is only used for the UPI QR image (optional). To change it:

1. Open the admin **Settings** screen.
2. Upload the new UPI QR image, enter the UPI ID and save.
3. The QR is uploaded with the Cloudinary unsigned preset `zstech_portal`.

The demo invoice and demo UPI QR are bundled so the portal works before any uploads are added.

## Website content

The admin **Website content** screen stores services, testimonials and FAQs in Supabase. The public `zstech.space` site fetches the public `site_content` table at runtime, so changes appear after a refresh. The admin can also export the content as `zstech-content.json`.

## Client sessions and password reset

- Client sessions persist across visits. Supabase refreshes the login token automatically.
- Admin → **Security → Client sessions** can **send a reset email**, **set a temporary password**, or **log out client** from every device.
- Setting a temporary password also logs the client out everywhere and forces a password change on next login.
- The client **Forgot password?** link sends a Supabase reset email. Configure custom SMTP in Supabase for production; the built-in email service is rate-limited. Use the admin temporary password if the email does not arrive.

## Security model

- Clients can only read their own rows (`client_id = auth.uid()`).
- Admin access is checked against `profiles.role = 'admin'`.
- Clients cannot read other clients' services, invoices, calendar, chat, files, feedback or referrals.
- Invoices and invoice files are filtered by `client_id`; draft invoices are hidden, and private invoice files use client-folder storage policies.
- The help bot reads only `src/public-knowledge.json` (public pages/FAQ) and never queries Supabase private tables.
- The admin “Ask admin” bot is local rules only. It never calls an AI service and never reads client portal data.
- The service role key is used only by the seed script and the two admin Edge Functions.
- `.env.local` is ignored by git.

## Not in V1

- Document signing
- Card payments / Stripe
- Welcome video
