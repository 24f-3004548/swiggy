# Swiggy Quad · Vercel + Supabase setup

**Start with [Quick Demo](#1-deploy-quick-demo-on-vercel).** Hriman can publish the TISS Mumbai demo before Shreyit creates the database. Add [hosted accounts](#2-create-a-hosted-supabase-project) when two students need to join the same pool from different devices. Both modes simulate payments, preparation and delivery.

| Owner | Task | Handoff |
| --- | --- | --- |
| Hriman · GitHub repository owner | Connect Vercel to `24f-3004548/swiggy`, deploy `main` and manage Vercel settings | Send Shreyit the stable HTTPS production URL |
| Shreyit · Supabase project owner | Create a shared project, apply migrations, load the catalog and provision student accounts | Send Hriman only the project URL and publishable key |
| Both | Test the production URL in separate browser profiles | Confirm shared membership and private carts |

## 1. Deploy Quick Demo on Vercel

1. Hriman signs in to [Vercel](https://vercel.com/new) with the GitHub account that owns the repository. Grant the Vercel GitHub App access to `24f-3004548/swiggy` and select **Import**. [Personal repository permissions](https://vercel.com/docs/git/vercel-for-github) require the owner for this step.
2. Use the settings below. Leave the Supabase and provider variables **unset** for the first build. Skip any automatic database provisioning.
3. Click **Deploy**. Check the build log for the pnpm version from [package.json](package.json). In the project settings, confirm the production branch is `main`.
4. Open the production URL in a fresh browser window. Choose **Start Quick Demo**. Expect **TISS Mumbai → Main Campus → Main Gate**, a populated menu and simulated pools. Switch to New Campus and confirm that its Main Gate is a separate pickup point.
5. Share the stable production URL with Shreyit. A commit-specific preview URL can change on the next deployment.

| Vercel setting | Value |
| --- | --- |
| Project name | `swiggy-quad` or another available name |
| Framework | Next.js |
| Root directory | Repository root (`./`) |
| Node.js | 24.x, matching [GitHub CI](.github/workflows/ci.yml) |
| Install, build and output overrides | Leave at framework defaults |
| Environment variable for Production and Preview | `ENABLE_EXPERIMENTAL_COREPACK=1` to use the [pinned pnpm version](https://vercel.com/docs/package-managers) |

**Stop here for a browser-only demo.** Each browser keeps its own simulated state. No Docker, Supabase, Sarvam or Swiggy login is required. See the [demo walkthrough](docs/demo-walkthrough.md).

## 2. Create a hosted Supabase project

1. Shreyit creates a dedicated organization and project in the [Supabase dashboard](https://supabase.com/dashboard). Choose a nearby region such as Mumbai if available. Save the database password in a password manager. Invite Hriman through [organization team settings](https://supabase.com/docs/guides/platform/access-control) if he needs dashboard access.
2. Under **Authentication → URL Configuration**, set **Site URL** to the stable Vercel HTTPS origin. Add only the specific redirect URLs needed for your auth flows.
3. Enable email/password sign-in. For a closed pilot, disable **Allow new users to sign up** in [Auth settings](https://supabase.com/docs/guides/auth/general-configuration). The app signs in existing users. The local CLI settings do not configure hosted Auth.
4. Check that the Data API is enabled and `public` is exposed. Keep `quad_private` and `vault` private. Confirm Supabase Vault is available for pickup codes. See [backend operations](docs/backend-operations.md) for Realtime and scheduled maintenance.
5. Copy the **project ref** from project settings for the CLI. Keep the database password, CLI access token, secret keys and service-role key out of Vercel and GitHub.

### Apply the schema

Use an up-to-date checkout of `main` with the [Supabase CLI](https://supabase.com/docs/reference/cli/supabase-db-push) installed. Run from the repository root. Replace the example ref with your own. Never target a shared or unrelated project by mistake.

```sh
git switch main
git pull --ff-only origin main
supabase login
supabase projects list
supabase link --project-ref YOUR_PROJECT_REF
supabase migration list --linked
supabase db push --linked --dry-run
```

Review the pending files against [supabase/migrations](supabase/migrations). For an existing database, back it up and test the pickup-code migration on a disposable copy first. It changes how existing bags receive codes. For a fresh project, confirm the expected migrations and apply them.

```sh
supabase db push --linked
supabase migration list --linked
```

The local and remote migration columns should now match. Stop on errors and inspect the first failing migration. Never reset a hosted database to fix setup.

### Load only the competition data

**Do not use `--include-seed` or run every seed file.** The [local configuration](supabase/config.toml) includes test users with published passwords and privileged roles. Never run `supabase/seeds/local-test-users.sql` on a hosted project.

For a fresh competition project, review and run these files **one at a time in this order** in its Supabase SQL Editor. Check the selected project before each run.

| Order | File | What it supplies |
| --- | --- | --- |
| 1 | [seed.sql](supabase/seed.sql) | Institutions, campuses, hubs, restaurants, menus and simulated offers |
| 2 | [campus-operations.sql](supabase/seeds/campus-operations.sql) | Capacity, feature flags, operational defaults and sample events |
| 3 | [tiss-scenario.sql](supabase/seeds/tiss-scenario.sql) | TISS venues, circles, events and simulated pools |

These are sample records for a competition environment. Rerunning these scripts can overwrite catalog changes or reschedule events. Keep them out of routine deployments.

Check the TISS data in the SQL Editor. Expect seven Main Campus hubs and four New Campus hubs.

```sql
select campus_id, count(*) as pickup_points
from public.campus_hubs
where campus_id in ('tiss-main', 'tiss-new')
group by campus_id
order by campus_id;
```

Under **Authentication → Users**, create two confirmed student accounts with distinct email addresses and strong unique passwords. Give each tester their own credentials privately. Leave both users unprivileged. Use [the role guide](docs/backend-operations.md) for separate staff or admin accounts.

## 3. Connect Vercel to Supabase

Shreyit copies the hosted **Project URL** and **publishable key** from the project's Connect dialog or [API key settings](https://supabase.com/docs/guides/api/api-keys). Hriman enters them under **Vercel → Project → Settings → Environment Variables** for **Production**.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Hosted project URL such as `https://YOUR_PROJECT_REF.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The matching `sb_publishable_…` key |
| `RATE_LIMIT_SECRET` | Recommended server-only random value. Generate once with `openssl rand -hex 32` and store privately. |

Keep previews in demo mode or give them a separate test project. Never copy the localhost URL or local key from [.env.example](.env.example) into Vercel. The [configuration code](src/lib/supabase/config.ts) uses the Supabase pair to enable accounts. Changing `DEMO_MODE` alone will not switch modes.

**Redeploy Production** from Vercel's Deployments tab after saving [environment changes](https://vercel.com/docs/environment-variables/managing-environment-variables). Existing builds retain their previous values.

### Optional services

- **Sarvam** uses server-only `SARVAM_API_KEY`. Food Guide can use its built-in rules without it. Leave `FOOD_GUIDE_FORCE_PROVIDER_FAILURE` unset outside tests.
- **Swiggy discovery** requires hosted accounts, provider access and a stable server-only `SWIGGY_TOKEN_KEY` generated with `openssl rand -base64 32`. Set `QUAD_PUBLIC_ORIGIN` to the production HTTPS origin. Follow [Swiggy MCP setup](docs/swiggy-mcp-setup.md) before enabling OAuth. The callback is `/api/swiggy/callback`. Listings are read-only.
- **Database credentials** stay out of the client. The application does not require `SUPABASE_SERVICE_ROLE_KEY`. Never prefix any secret with `NEXT_PUBLIC_`.

## 4. Verify the deployment

- [ ] In a fresh signed-out window, open `/api/session`. Expect `"mode":"account"` and `"signedIn":false`. A demo-only deployment returns `"mode":"demo"`.
- [ ] Open `/login` in two separate browser profiles. Exit Quick Demo first. Sign in as different students and select the same TISS campus and Main Gate.
- [ ] Put different dishes from the same restaurant into each cart. Create a new pool in one window and join from the other. Both students should see two participants and only their own items.
- [ ] Reload, sign out and check that private data disappears. Verify that a student cannot view observed admin analytics.
- [ ] Open Quick Demo again and verify that account carts and orders remain separate.

## 5. Deploy future changes

[Quad CI](.github/workflows/ci.yml) runs application checks and a disposable Supabase database suite on pull requests to `main` and pushes to `main`. It never migrates the hosted database. [Vercel's Git integration](https://vercel.com/docs/git) handles previews and deploys the production branch independently of CI.

For schema changes, validate in a separate project first. Apply backward-compatible migrations before deploying code that needs them. Defer destructive changes until old deployments no longer depend on the old schema. Rolling back Vercel does not roll back Postgres.

| Symptom | First check |
| --- | --- |
| Repository missing during Vercel import | Hriman must import through the owning GitHub account and grant the Vercel app repository access. |
| Only demo mode appears | Exit Quick Demo, check both Production variables, redeploy and inspect `/api/session`. |
| Login fails | Check that the user is confirmed in the same project as the URL and key. Local test credentials do not apply. |
| Account menus are empty | Check migration history, the catalog import and the selected campus and hub. |
| Swiggy connection fails | Check the callback origin and provider authorization. Quick Demo works independently. |
