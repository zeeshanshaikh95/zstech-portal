# ZS Tech Client Portal — V1

Private client portal for ZS Tech at `my.zstech.space`.

- Client portal: `/`
- Admin panel: `/admin/`
- Frontend: static HTML/CSS/vanilla JS on GitHub Pages
- Backend: Supabase (Postgres, Auth, Realtime, Storage)
- Invoices: Cloudinary URLs (uploaded by admin)
- Payments: UPI QR only. **No Stripe, no card payments in this portal.**

## What is already in this repo

- `supabase/migrations/0001_init.sql` — tables, indexes, RLS policies, storage policies, realtime, RPCs
- `supabase/functions/admin-create-client/index.ts` — admin-only Edge Function for creating client logins
- `scripts/build.mjs` — builds `dist/` and injects the public Supabase config at deploy time
- `scripts/seed.mjs` — creates the admin and demo accounts plus demo projects, invoices, calendar, chat, feedback and referrals
- `.github/workflows/deploy.yml` — GitHub Pages deployment

## 1. Create the Supabase project

1. Go to <https://supabase.com/dashboard> and create a free project.
2. Pick a region close to India (Mumbai/Singapore).
3. Save the database password somewhere safe.
4. Open **Project Settings → API** and copy:
   - Project URL
   - `anon public` key
   - `service_role` key (keep this secret)

## 2. Run the database migration

Open **SQL Editor** in Supabase and run the full contents of:

```text
supabase/migrations/0001_init.sql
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
- Blue Mirror: `bluemirror@zstech.space`

Both demo clients must change their temporary password on first login.

## 5. Deploy the Edge Function

```bash
supabase functions deploy admin-create-client
```

The function uses the automatically available `SUPABASE_SERVICE_ROLE_KEY` inside Supabase. Do not put that key in the frontend.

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

## 8. Cloudinary setup

Invoices and the UPI QR image are stored on Cloudinary. The portal only stores the public URL.

1. Create a free account at <https://cloudinary.com>.
2. Open **Settings → Upload → Upload presets → Add upload preset**.
3. Name it `zstech_portal`.
4. Set **Signing mode** to **Unsigned**.
5. Optional: set a folder such as `zstech-portal`, and restrict allowed formats to images and PDFs.
6. Save the preset.
7. In the portal admin → **Settings**, enter:
   - Cloudinary cloud name (from the Cloudinary dashboard)
   - Unsigned upload preset (`zstech_portal`)
   - WhatsApp number
   - UPI ID
8. Save. The admin can now upload invoice files and the UPI QR from the portal.

Unsigned uploads are used so no secret key ever reaches the browser. Keep the preset limited to the formats and file size you need. You can also upload manually in Cloudinary and paste the URL into the invoice form instead.

The demo invoice and demo UPI QR are bundled with the portal, so you can test everything before Cloudinary is connected.

## Security model

- Clients can only read their own rows (`client_id = auth.uid()`).
- Admin access is checked against `profiles.role = 'admin'`.
- Clients cannot read other clients' services, invoices, calendar, chat, files, feedback or referrals.
- The help bot reads only `src/public-knowledge.json` (public pages/FAQ) and never queries Supabase private tables.
- The service role key is used only by the seed script and the `admin-create-client` Edge Function.
- `.env.local` is ignored by git.

## Not in V1

- Document signing
- Card payments / Stripe
- Automatic invoice generation
- Welcome video
