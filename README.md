# Anime Tracker

Browse your AniList watchlist, search for anime, and log episodes as they air.

## Run locally on Windows

Use Node.js 22 or later. Open PowerShell in the `watchlist` folder. If the original prototype is running on port 4173, stop it first.

```powershell
npm.cmd install
npm.cmd run dev
```

Open [Anime Tracker](http://127.0.0.1:4173) and choose **Connect AniList**. The app can reuse the prototype's parent `.env`. For a standalone copy, create `.env.local` from `.env.example` and set `ANILIST_CLIENT_ID` and `ANILIST_CLIENT_SECRET`. Register `http://127.0.0.1:4173/oauth/callback` as the redirect URL in your [AniList developer settings](https://anilist.co/settings/developer). Restarting the app clears the session and requires reconnecting.

Use the sun or moon button in the header to switch themes. The app starts with your system preference and saves your selection in this browser.

## Launch screens

The initial loading screen uses the cassette icon and follows the selected theme. It disappears when the initial session and watchlist requests finish. Refreshing the list does not reopen it.

Installed Android apps use the manifest's background color and icons for the system splash. Installed iOS apps can use the matching startup images in `public/splash` for the supported screen sizes and orientations. Other devices may show their browser's default launch screen.

After changing `public/icon-512.png`, run `npm.cmd run splash:generate` to rebuild the iOS startup images. Reinstalling the app may be necessary to refresh cached launch assets.

## Track a show

- **Add anime** searches AniList for a title or season. Open a result to set progress, status, and an optional rating. New entries start with the available episode count. Selecting **Plan to Watch** for a new entry resets progress to 0. Existing entries retain their progress.
- The entry dialog focuses and selects the episode count when opened. Press **Enter** in the episode or rating field to save.
- **+1** logs one episode for a show in **Continue Watching**. **Edit** lets you change the episode count or the watch status.
- Airing cards show the watched, aired, and total counts when available, plus the next scheduled episode in your browser's local time. If 9 of 12 episodes have aired, the tracker accepts up to 9. Choose **Refresh** to check the latest schedule.
- If AniList's schedule is missing or stale, you can keep or lower your saved count and change the watch status. If you previously saved a count above the airing limit, use **Edit** to correct it.
- When AniList marks a title as finished and you have watched every episode, it appears under **Completed**. Saving that progress also records **Completed** on AniList. For older fully watched entries, open **Edit** and save to sync the status back to AniList. Caught-up airing shows stay in their current category.

## Find recommendations

Open **For You** after connecting AniList. Picks come from community recommendations for up to six titles you’ve started or completed. The tracker prioritizes higher personal scores and skips titles you rated under 70 out of 100, dropped titles, and titles you haven’t started. When personal picks are scarce, popular AniList titles fill the list, including when you have no viewing history. Adult titles, skipped picks, and anything already on your watchlist are excluded from new picks. Use **Refresh picks** after updating your AniList history or ratings.

Use **Airing now** or **Finished airing** to filter by AniList's release status. AniList tags can flag sexual content, but a missing tag leaves the fanservice level unknown. Fanservice labels and personal low marks are available in **Watchlist**, **For You**, and **Schedule**. A low mark is a personal assessment and does not override an AniList flag. Use the fanservice filters to narrow each view. When account sync is enabled, the tracker syncs low marks and skipped picks across devices. **Skipped picks** and **Refresh picks** appear above the recommendations.

## Browse and navigate

- **Watchlist** supports title search, sorting, genre and fanservice filters. Use **Compact view** to change the list density.
- **For You** supports airing status, genre and fanservice filters. Skipping or adding a pick updates the current cards without fetching a new set. **Refresh picks** and returning to For You fetch fresh recommendations.
- Fanservice filters use **Any**, **Low**, **Flagged** and **Unknown**. Flagged refers to AniList's content flags.
- **Schedule** offers local-date buttons for the next rolling 168 hours. Select a date to see its episodes. Empty dates at the window boundaries are hidden, while empty dates between populated days remain visible. Scroll the date selector horizontally on narrow screens. Use the layout button to switch between list and poster grid. The browser remembers the selected layout locally. **My watchlist** limits the schedule to tracked titles, and **Refresh** checks for updates.
- The poster grid limits titles to two lines. Select a poster for details.
- **Back to top** appears after scrolling in Watchlist, For You and Schedule. On mobile it is an arrow-only button.

Select a poster in the watchlist, search results, or **For You** to see a larger image, genres, the AniList community score, and the synopsis when available. Choose **Read more** to expand a long synopsis.

## Verify locally

Set `WATCHLIST_DEMO=1` in `.env.local` and restart. In **Continue Watching**, Overgeared starts at 8 watched and 9 aired. Click **+1** once and confirm the card says **Caught Up**. Open **Edit** and try to save 10. The form should block the save. The **Missing schedule** entry lets you check how the app displays unavailable schedule data. Demo changes reset on restart.

Run `npm.cmd test` for the server tests and `npm.cmd run build` for a production build.


## Prepare a private Vercel deployment

1. In Vercel, set the project root to the folder containing this `package.json`. Keep `.env` and `.env.local` out of Git.
2. In a Firebase project dedicated to the tracker, enable **Email/Password** and **Email link (passwordless sign-in)** under Authentication. Add the production hostname under **Authorized domains**. In Authentication's email templates, set the custom action URL to `https://YOUR-PRODUCTION-DOMAIN/oauth/email-link`. The tracker handles sign-in links, so use a dedicated Firebase project.
3. Create a production AniList client with redirect URL `https://YOUR-PRODUCTION-DOMAIN/oauth/callback`. Keep the local client for development.
4. Set these variables for **Production** in Vercel, then redeploy.

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | Your stable HTTPS production origin, without a path |
| `ANILIST_CLIENT_ID` | Production AniList client ID |
| `ANILIST_CLIENT_SECRET` | Production AniList client secret |
| `FIREBASE_API_KEY` | Web API key from the Firebase project |
| `OWNER_EMAIL` | The single email address allowed to access the tracker |
| `SESSION_SECRET` | A stable 32-byte random secret encoded as 64 hexadecimal characters |

Generate the session secret locally:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Open the canonical production URL, request a link, open it, and select **Continue**. Then connect AniList. Each browser needs its own sign-in and AniList connection. Sessions last seven days and survive server restarts while the same session secret is configured. Progress is shared through AniList. The existing local setup continues to use AniList directly when the owner sign-in variables are unset.

## Enable recommendation sync

1. In the same Firebase project used for sign-in, create the default **Cloud Firestore** database in production mode. Find your account's UID under **Authentication → Users**.
2. In **Firestore Database → Rules**, add this match block inside `match /databases/{database}/documents` and replace `YOUR_FIREBASE_UID` with that UID. Publish the rules.

```text
match /watchlistOwners/{uid}/recommendationPreferences/{viewerId} {
  allow get, create, update: if request.auth != null
    && request.auth.uid == uid
    && uid == "YOUR_FIREBASE_UID"
    && request.auth.token.email_verified == true;
}
```

3. Add `FIREBASE_PROJECT_ID` to the Vercel production environment using the **Project ID** from Firebase project settings, then redeploy.
4. Sign out and sign in again on each browser with an existing session, reconnect AniList, and open **For You**. The tracker imports each browser's existing skips and low fanservice marks on its first successful sync. Changes saved to your account take precedence over older browser marks.

Without `FIREBASE_PROJECT_ID`, preferences stay in browser storage, including in demo mode.

## Set an owner password

Use the existing Firebase user whose verified address matches `OWNER_EMAIL`. If the account has never signed in, choose **Use an email link instead** in the tracker and complete sign-in once.

In Firebase Console, open **Authentication → Users** and send a password reset email for that existing account. Set a unique password using the link, then use **Sign in** in the tracker. If the Firebase project uses a custom email action handler that only handles sign-in links, an administrator can instead [set the password on the existing Firebase user by UID](https://firebase.google.com/docs/auth/admin/manage-users#update_a_user).

Use the same Firebase project and Vercel environment variables. The email link remains available as a fallback.


## CI and deployments

GitHub Actions runs `npm ci`, `npm test`, and `npm run build` on pushes and pull requests that change application or configuration files. Changes confined to `README.md` and Markdown files under `docs/` skip this workflow. You can also run it manually from the Actions tab.

Vercel handles deployments through its Git integration. The repository's `vercel.json` runs `scripts/ignore-build.mjs` before building. It compares the current commit with the last successful deployment on the branch and skips builds when only those documentation files changed. Vercel may show a canceled deployment entry for a skipped build.

The first deployment on a branch, or a deployment where the previous commit is unavailable, builds normally. Mixed code and documentation changes also build. The GitHub Actions checks and Vercel deployment run independently. To require CI before merging, configure a required `verify` check in GitHub branch protection. Path-skipped workflows can leave required checks pending, so account for documentation-only pull requests before enabling that requirement.
