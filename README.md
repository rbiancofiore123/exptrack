# Splitpot

Shared expense splitting in about 30 currencies. Static site (GitHub Pages) + Supabase.

## Setup

1. **Supabase project**: create one at supabase.com (free tier), in an EU region.
2. **Database**: SQL Editor > New query, paste `schema.sql`, Run.
   Already running an older version? Run the files in `migrations/` instead, in date order.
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
- Anyone in a group can edit, invite others and delete the group.
- Anyone who finds the site can sign up and create their own groups; they cannot
  see yours.

## Features

- Equal, exact, percentage and share-based splits.
- About 30 currencies with daily NBP rates (fetched automatically). Star the ones you use most and they sit on top of every currency list (saved on that device). Any pair converts through PLN, and each expense keeps the rates it was saved with.
- Optional category and note on each expense.
- Search the activity list and filter it by category.
- **Export CSV** downloads the rows currently shown (respects search and filter).

## Development

The money logic (`conv`, `parse`, `allot`, `balances`, `simplify`) lives in
`money.js`, with no DOM or network. Tests use Node's built-in runner, so there
is nothing to install (Node 20 or newer):

```
npm test
```

GitHub Actions runs the same tests on every push and pull request
(`.github/workflows/test.yml`). The site itself still needs no build step.

## Test before real use

Sign in as two different emails, check that an expense added by one shows for the
other, and that a third email sees nothing.
