# Reviewer demo account

App Review needs a working sign-in. Do not commit the reviewer email or
password. Put them only in App Store Connect review notes and in the
hosted Supabase project.

Production builds must not set `EXPO_PUBLIC_DEMO`. Reviewers use a real
account on the hosted project.

## Create the account

1. In the hosted Supabase dashboard, open Authentication and add a user.
   Use an email the owner controls, for example `reviewer@your-domain`.
   Set a strong password. Turn off "Confirm email" only if the hosted
   project already allows password sign-in without a mailbox the reviewer
   can open.
2. Copy the new user's UUID. Do not paste it into git.
3. In the SQL editor, mark the profile ready for review. Replace the
   UUID. This does not create credentials:

```sql
UPDATE public.users
SET
  city = 'Austin',
  country = 'US',
  onboarded_at = COALESCE(onboarded_at, now())
WHERE id = '00000000-0000-0000-0000-000000000000';
```

4. Optional: sign in once on a device, scan or type one receipt, and
   leave that meal on the account so Home is not empty.
5. Put the email and password in App Store Connect → App Review
   Information. Use the notes in `store/ios/review-notes.txt`.

## Account deletion during review

Delete Account stays on Profile (`profile-delete`). If a reviewer deletes
the account, create it again with the same steps before the next review.

## What not to do

- Do not commit the reviewer password, service-role key, or user UUID.
- Do not grant the reviewer a moderator or admin role unless review notes
  say so.
- Do not enable demo mode in the production EAS profile.
