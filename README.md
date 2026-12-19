# Social for Noyau

Follow the social accounts of each of your [Noyau](https://github.com/getnoyau/noyau) projects, and plan their posts in a calendar.

Only the posts you schedule yourself are published. The plugin never likes, replies or changes anything else on a social account.

## What it does

- **Accounts per project**: Instagram, TikTok, X, YouTube, Facebook, LinkedIn, Threads and Telegram. The plugin looks for profile links in the project's folder and proposes them. You confirm what to follow.
- **Daily figures**: one snapshot per account and per day, with followers, posts, views or reach, likes, comments, shares and saves. Each figure keeps its source and the time it was read.
- **Overview**: totals, one card per network, the change over 7 or 30 days, a network filter, charts over 7, 30 or 90 days, and a CSV export.
- **Calendar**: week and month views with a coloured tag and a filter per network. Write a draft, schedule it through Zernio, move it or cancel it until it is published. Posts created in Zernio for the same accounts are shown too.

## Install

In Noyau, open **Administration › Plugins › Install › Git** and paste `https://github.com/getnoyau/noyau-plugin-social`. Noyau 0.336.0 or later is required.

Then open **Social** in the sidebar:

1. Choose a project.
2. In **Zernio**, paste a [Zernio](https://zernio.com) API key. Read access is enough for the figures. To schedule posts, the key also needs write access to posts.
3. In **Accounts**, confirm the accounts found, or add one by hand.

The first figures arrive within a minute. Zernio also gives the last 90 days, so the changes show at once when it has them.

## Where the figures come from

| Source | Used for |
|---|---|
| Zernio | Accounts linked to a Zernio account: every figure, day by day. Follower counts need a Zernio plan with analytics. |
| Public profile page | Accounts that are not linked: the follower count only, when the site shows it and its `robots.txt` allows reading. In practice, Telegram channels and TikTok profiles. |

Instagram, Facebook, Threads and LinkedIn do not allow their public pages to be read this way, and most YouTube channel pages are too large. Link those accounts to Zernio. The plugin never signs in to a network and never works around a protection.

## How the figures are computed

- **Change in followers**: the latest snapshot against the one 7 or 30 days earlier. When that day is missing, the nearest earlier snapshot is used. Without one, no change is shown.
- **Engagement rate**: likes, comments, shares and saves of the last 7 days, divided by the views of the same days, or by the reach when the network reports no views. The change compares it with the same rate 7 or 30 days earlier.
- **Totals**: the change only counts accounts that have a figure on both dates.
- Days follow UTC. A figure with ≈ was rounded by the site.

## How posts are published

- A draft stays in Noyau. **Schedule** sends the post to Zernio, which publishes it at the chosen time, even when Noyau is stopped.
- Zernio checks the post first. When a network would refuse it, the reason is shown and the post stays a draft.
- The time must be at least 5 minutes ahead. A post is never published at once.
- Moving or cancelling a post changes it in Zernio first. Cancelling less than a minute before its time, or 15 minutes for YouTube, may be too late.
- When Zernio's answer is lost, the post is marked as not confirmed. The plugin looks for it in Zernio before it sends anything again, so a post is not sent twice.
- Files are added by public `https://` link. Uploading from your device is not possible yet.
- **TikTok** posts go to your TikTok inbox, where you finish them. To publish directly, choose it in the post and confirm.
- The states are read again while the calendar is open.

Scheduling needs an account linked to Zernio. Another publishing tool can be added next to `lib/publish-zernio.js`.

## Permissions

| Permission | Why |
|---|---|
| `projects:read` | List your projects. |
| `projects:links` | Find profile links in a project's folder. The plugin receives the links, not the files. |
| `secrets:account` | Keep your Zernio key sealed. It is never sent back to the page. |
| `schedules` | Take the daily snapshots. |
| `storage:large` | Keep more than a year of figures and posts. |
| `web:read` | Read public profile pages. |
| `network:api.zernio.com` | Read your figures from Zernio, and send it the posts you schedule. |

Accounts, figures, posts and the key belong to your Noyau account. Other people on the same Noyau do not see them.

## Develop

```sh
npm install
npm run validate   # checks noyau-plugin.json
npm test           # unit tests, with a fake Zernio
npm run build      # builds ui/ from ui-src/
```

Browser tests install the plugin in a separate Noyau server with a fake Zernio. Place this repository inside a built Noyau checkout, in `.plugin-social/` for example, then run from that checkout:

```sh
npx playwright test --config .plugin-social/e2e/playwright.config.mjs
```

| Folder | Role |
|---|---|
| `server.js`, `lib/` | Routes and the daily task, run in Noyau's isolated process. |
| `ui-src/` | React source of the page. `ui/` is its readable build. |
| `test/`, `e2e/` | Unit and browser tests. |
| `vendor/plugin-sdk/` | Copy of `@getnoyau/plugin-sdk` 0.5.0, until that version is on npm. |

## Licence

MIT. Network marks come from [Simple Icons](https://simpleicons.org) (CC0) and belong to their owners.
