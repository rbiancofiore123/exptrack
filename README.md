# Splitpot

Shared expense splitting in about 30 currencies. Static site (GitHub Pages) + Supabase.

## Setup

1. **Supabase project**: create one at supabase.com (free tier), in an EU region.
2. **Database**: SQL Editor > New query, paste `schema.sql`, Run.
   Already running an older version? Run the files in `migrations/` instead, in date order (each is safe to run twice).
   The last two add people management (`2026-12-26-people.sql`) and expense validation
   (`2026-12-27-expense-validation.sql`). Until `2026-12-26-people.sql` is run, the People screen shows a
   notice instead of changing anything.
   After `2026-12-24-group-owner.sql`, check the owners with `select name, owner from groups;`
   (existing groups get the first person with access, which is normally the creator).
3. **Keys**: copy the Project URL and the *publishable* key into `config.js`.
4. **GitHub**: create a public repository, upload all these files.
   Then Settings > Pages > Deploy from a branch > `main`, `/ (root)`.
5. **Redirect**: in Supabase, Authentication > URL Configuration, set Site URL to
   your Pages address (`https://<user>.github.io/<repo>/`) and add it to Redirect URLs too.
6. **Email sender**: Authentication > SMTP settings. Without this, Supabase only
   emails your own team members, 2 messages per hour.
   A simple option for a PoC is Gmail: turn on 2-Step Verification, create an
   App Password, then use host `smtp.gmail.com`, port `465`, your Gmail address
   as user and sender, and the App Password as password.
   (Brevo or Resend also work.) The SMTP password goes only into Supabase.

## Use

Sign in with your email, create a group, tap **Invite**, enter the other
person's email, and send them the site link.

## Security

- Row-level security limits each signed-in user to groups listed for their email.
- Every row carries `group_id` (the tenant id).
- Every group has an owner (its creator). Only the owner can delete the group, invite people or remove someone's access. Other members can add expenses, payments and people, rename or hide people, and delete people who have no expenses. The owner cannot remove their own access.
- **Handing over:** the owner taps *Invite > Make owner* next to someone who already has access. The old owner stays in the group as a normal member. Ownership only ever moves by this explicit step.
- **Leaving:** a member can leave from *People > Leave this group*. Only their access is removed: their name, expenses and balances stay in the group, and the owner can invite them again. The owner cannot leave until they have handed the group over.
- **If the owner has disappeared:** there is no automatic promotion (anyone could wait for the right moment). The Supabase admin fixes it in the SQL Editor:
  `update groups set owner = 'new@email.com' where name = 'Group name';` (the new owner needs access to the group).
- Anyone who finds the site can sign up and create their own groups; they cannot
  see yours.

## Features

- Equal, exact, percentage and share-based splits.
- About 30 currencies with daily NBP rates (fetched automatically). Star the ones you use most and they sit on top of every currency list (saved on that device). Any pair converts through PLN, and each expense keeps the rates it was saved with. When you pick a past date, the rate field switches to the NBP rate of that day (or of the last business day before it, for weekends and holidays); a rate you typed yourself is never overwritten.
- Optional category and note on each expense.
- Search the activity list and filter it by category.
- **Export CSV** downloads the rows currently shown (respects search and filter).

## Development

The money logic (`convert`, `parse`, `allot`, `balances`, `simplify`, the date helpers) lives in `money.js`, with no
DOM or network. Install the test tools once (Node 20 or newer):

```
npm install
npx playwright-core install chromium-headless-shell   # once, for the browser tests
```

| Command | What it checks |
|---|---|
| `npm test` | Unit tests of the money logic (no setup needed) |
| `npm run test:db` | `schema.sql` and every migration in a real Postgres engine (PGlite) with row-level security: fresh install, upgraded install, migrations run twice, permissions, people, expense validation, the lost-update race |
| `npm run test:browser` | The whole app in headless Chromium with Supabase and NBP faked: sign-in, expenses, editing, undo, settle-up, currencies, people, owner and hand-over, layout and accessibility on four screen sizes, time zones, the security headers |
| `npm run lint` | ESLint |
| `npm run test:all` | Everything above except lint |

GitHub Actions runs lint and all three test groups on every push and pull request.

**Browser safeguards in `index.html`.** The Supabase script is pinned with a subresource-integrity hash, and a
Content-Security-Policy limits what the page may load and contact (this site, jsDelivr, Google Fonts, your
Supabase project and `api.nbp.pl`). Two things to remember:

- If you change the `supabase-js` version in the script tag, also update its `integrity` hash, or the browser
  will refuse the script and the app will not sign anyone in. To get the hash:
  `curl -s <script url> | openssl dgst -sha384 -binary | openssl base64 -A` and prefix it with `sha384-`.
- If you move to another Supabase project, the policy already allows any `*.supabase.co` address.

GitHub Actions runs the same tests on every push and pull request
(`.github/workflows/test.yml`). The site itself still needs no build step.

## Test before real use

Sign in as two different emails, check that an expense added by one shows for the
other, and that a third email sees nothing.
