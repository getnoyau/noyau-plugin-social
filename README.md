# Social for Noyau

Follow the social accounts of each of your [Noyau](https://github.com/getnoyau/noyau) projects, and plan their posts in a calendar.

Only the posts you schedule yourself are published. The plugin never likes, replies or changes anything else on a social account.

## What it does

- **Accounts per project**: Instagram, TikTok, X, YouTube, Facebook, LinkedIn, Threads and Telegram. The plugin looks for profile links in the project's folder and proposes them. You confirm what to follow.
- **Daily figures**: one snapshot per account and per day, with followers, posts, views or reach, likes, comments, shares and saves. Each figure keeps its source and the time it was read.
- **Overview**: totals, one card per network, the change over 7 or 30 days, a network filter, charts over 7, 30 or 90 days, and a CSV export.
- **Calendar**: week and month views with a coloured tag and a filter per network. Write a draft, schedule it, move it or cancel it until it is published. Posts created directly in the connected service are shown too.
- **Preview**: your Instagram grid or TikTok profile as it is now, next to what it becomes with the planned posts. Drag a planned post to change its place, then save the new times to the calendar.
- **Brand**: the art direction of the project: colours with their contrast ratios, fonts, logos and avatars, tone, writing rules and examples of posts to write or to avoid. The first opening fills it from the project's folder; you change everything afterwards. Reading the folder again only adds what is new.
- **Audit**: your last 20 posts ranked by engagement, reach or time, the formats, times and hashtags that work, and at least 3 recommendations written by the AI of your Noyau account every week. Each one shows the figures behind it.
- **Trends**: subjects and ways of posting, hashtags and sounds of the project's niche, read every day. Choose up to 6 topics, and up to 10 competitors or media to follow. Each trend shows its date and links to the posts it comes from.
- **Connections**: the services that read figures and publish. [Zernio](https://zernio.com) is the first one; [others can be added](#add-a-service).

## Install

In Noyau, open **Administration › Plugins › Install › Git** and paste `https://github.com/getnoyau/noyau-plugin-social`. The minimum Noyau version is in `noyau-plugin.json`; installation tells you if yours is too old.

Then open **Social** in the sidebar:

1. Choose a project.
2. In **Connections**, connect [Zernio](https://zernio.com) with an API key. Read access is enough for the figures. To schedule posts, the key also needs write access to posts.
3. In **Accounts**, confirm the accounts found, or add one by hand. When two connected services serve the same account, choose which one gives the figures and which one publishes.

The first figures arrive within a minute. Zernio also gives the last 90 days, so the changes show at once when it has them.

## Where the figures come from

| Source | Used for |
|---|---|
| Connected service | Accounts linked to one of its accounts: every figure it has, day by day. With Zernio, follower counts need a plan with analytics. |
| Public profile page | Accounts that are not linked: the follower count only, when the site shows it and its `robots.txt` allows reading. In practice, Telegram channels and TikTok profiles. |

Instagram, Facebook, Threads and LinkedIn do not allow their public pages to be read this way, and most YouTube channel pages are too large. Link those accounts to a connected service. The plugin never signs in to a network and never works around a protection.

## How the figures are computed

- **Change in followers**: the latest snapshot against the one 7 or 30 days earlier. When that day is missing, the nearest earlier snapshot is used. Without one, no change is shown.
- **Engagement rate**: likes, comments, shares and saves of the last 7 days, divided by the views of the same days, or by the reach when the network reports no views. The change compares it with the same rate 7 or 30 days earlier.
- **Totals**: the change only counts accounts that have a figure on both dates.
- Days follow UTC. A figure with ≈ was rounded by the site.

## How the audit works

- It reads the posts of the last 90 days from the connected service, once a day after you first open the page. Promoted posts are left out.
- **Engagement**: likes, comments, shares and saves of a post, divided by its views, or by the people reached when the network gives no views. **vs usual** compares it with the median post of the same account, so that networks can be ranked together.
- Posts less than two days old are ranked and marked as still growing, but do not count in the formats, times and hashtags. A group of fewer than 3 posts is marked as too small.
- Recommendations need 5 posts with figures. The AI receives the figures above and the start of each post, plus the tone and rules of the Brand page. A recommendation that does not cite one of these figures is not shown.

## Where the trends come from

| Source | Used for |
|---|---|
| Bluesky, Mastodon and Lemmy | Public posts of the last 7 days about your topics. |
| Mastodon | Daily uses of each hashtag: the last three full days against the three before. |
| Connected service | With Zernio: the top posts of a hashtag and the trending sounds on Instagram (account connected with Facebook Login), and the trending sounds of TikTok (TikTok for Business). Sounds are those of the whole network. |
| Accounts you follow | Telegram channels, Bluesky accounts, and sites with an RSS or Atom feed. |

The AI groups these posts into subjects and formats, with one call a day for each project. It only receives public posts. A trend needs two different authors among the posts it cites; dates and links come from the posts themselves, never from the AI. Without the AI, hashtags and sounds still work.

Instagram, TikTok, X and YouTube do not let their public pages be read, so a competitor cannot be followed there. Topics are sent to these public sites as search words.

## How posts are published

- A draft stays in Noyau. **Schedule** sends the post to the connected service, which publishes it at the chosen time, even when Noyau is stopped.
- The service checks the post first. When a network would refuse it, the reason is shown and the post stays a draft.
- The time must be at least 5 minutes ahead. A post is never published at once.
- Moving or cancelling a post changes it in the service first. Cancelling less than a minute before its time, or 15 minutes for YouTube, may be too late.
- When the answer of the service is lost, the post is marked as not confirmed. The plugin looks for it there before it sends anything again, so a post is not sent twice.
- One post goes out through one service. Accounts that publish through different services need one post each.
- Pick photos and videos on your device (images up to 20 MB, videos up to 100 MB), or add a public `https://` link. Picked files are sent to the service, which gives them the public address the networks download.
- **TikTok** posts go to your TikTok inbox, where you finish them. To publish directly, choose it in the post and confirm.
- The states are read again while the calendar is open, and every 15 minutes in the background. When a network refuses a post, Noyau sends you a notification that opens it.

## Permissions

| Permission | Why |
|---|---|
| `projects:read` | List your projects. |
| `projects:links` | Find profile links in a project's folder. The plugin receives the links, not the files. |
| `ai:complete` | Write the recommendations of the audit and group the posts of the trends. Noyau's administrator can turn it off. |
| `projects:brand` | Fill the Brand page with the colours, fonts, logos and brand documents of a project. The plugin receives the result, not the files. |
| `secrets:account` | Keep the keys of your services sealed. They are never sent back to the page. |
| `schedules` | Take the daily snapshots, check the posts whose time has come, and prepare the audit and the trends. |
| `notifications` | Tell you when a planned post was not published. |
| `files:device` | Receive the photos and videos you pick for a post. |
| `media:thumbnail` | Make small images for the grid and the files of a post. |
| `storage:large` | Keep more than a year of figures, the posts and their small images. |
| `web:read` | Read public profile pages, and the public posts of the trends. |
| `network:api.zernio.com` | Read your figures from Zernio, and send it the posts you schedule. |
| `network:media.zernio.com`, `network:*.r2.cloudflarestorage.com` | Send files to Zernio and show them. |
| `network:` hosts of Instagram, Facebook and TikTok images | Show the images of your recent posts. |

Accounts, figures, posts and the key belong to your Noyau account. Other people on the same Noyau do not see them.

## Add a service

A service is one folder in `lib/providers/`, listed in `PROVIDERS` in `lib/providers/index.js`. Nothing else in the plugin names a service. It declares what it can do in `can`; the rest of the plugin only asks for that.

| `can` | Functions of the client |
|---|---|
| always | `verify()` throws when the key is refused. `accounts()` → `[{ id, network, handle, name, group, followers, lost }]` |
| `stats` | `stats(ids, from, to)` → `{ rows: [{ account, date, followers, posts, views, reach, likes, comments, shares, saves }], limited }`. Leave out what the service does not know; never send 0 instead. At most 25 accounts and 90 days are asked at once. |
| `publish` | `check(post)` → `[{ network, message }]`, `schedule(post, attempt)`, `change(post)`, `cancel(remoteId)`, `find(ownId)`, `one(remoteId)`, `list(links, from, to)` |
| `media` | `upload({ id, name, type, size })` → public `https://` address of a file picked on the device |
| `posts` | `profile(id)` → `{ name, avatar }`, `posts(id, limit)` → `[{ id, text, at, url, picture, kind }]` |
| `insights` | `insights(id, from, to)` → `[{ id, at, url, text, format, views, reach, likes, comments, shares, saves }]`, without promoted posts. `format` is `video`, `carousel`, `image` or `text`. |
| `trends` | `sounds(id, network)` → `[{ id, title, by, url }]`, `hashtag(id, network, tag)` → `[{ id, text, at, url, score, format }]`. Both answer `null` when the network gives nothing like it. |

A planned post comes back as `{ remoteId, ownId, status, text, at, media, results }`. `status` is `draft`, `scheduled`, `approval`, `publishing`, `published`, `failed` or `cancelled`. `attempt` is the same when the same post is sent again: use it as the idempotency key.

An error shown to the user has a `statusCode` and a `code`: `key`, `access`, `busy`, `down`, or `unsure` when a write may or may not have worked. Never include the service's own text: it can hold private details.

The smallest service:

```js
// A small service: it knows the accounts and their followers, and can do nothing else.
const API = "https://api.example.com/v1";

export default {
  id: "example",
  name: "Example",
  site: "https://example.com",
  description: "Followers of your X accounts.",
  networks: ["x"],
  can: ["stats"],
  credential: { label: "API key", hint: "Create one in Example, with read access." },

  connect(ctx, key) {
    const get = async (path) => {
      const response = await ctx.fetch(`${API}${path}`, { headers: { authorization: `Bearer ${key}` } });
      if (response.ok) return response.json();
      const refused = response.status === 401;
      throw Object.assign(new Error(refused ? "Example refused the API key." : "Example did not answer. The next update will try again."), { statusCode: refused ? 422 : 502, code: refused ? "key" : "down" });
    };
    return {
      verify: () => get("/me"),
      accounts: async () => (await get("/accounts")).map(({ id, username, followers }) => ({ id, network: "x", handle: username, name: username, group: null, followers, lost: false })),
      async stats(ids, from, to) {
        const days = await get(`/followers?ids=${ids.join(",")}&from=${from}&to=${to}`);
        return { rows: days.map(({ id, date, followers }) => ({ account: id, date, followers })), limited: false };
      },
    };
  },
};
```

Then add its host to `permissions` in `noyau-plugin.json` (`network:api.example.com`) and to the table above, and test it with a fake server as in `test/fake-zernio.js`. A service connects with a key the user pastes. Signing in with OAuth is not possible yet.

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
