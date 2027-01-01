# Social for Noyau

Follow the social accounts of each of your [Noyau](https://github.com/getnoyau/noyau) projects, and plan their posts in a calendar.

Only the posts you schedule yourself are published. The plugin never likes, replies or changes anything else on a social account.

## What it does

- **Accounts per project**: Instagram, TikTok, X, YouTube, Facebook, LinkedIn, Threads, Telegram and [Reddit](#reddit). The plugin looks for profile links in the project's folder and proposes them. You confirm what to follow: only an account that is surely the project's own is ticked in advance, such as the one its comments use, or the only one of its network when the README, the docs or a page of the site shows it. Accounts that the project's agents [already list](#figures-from-your-agents) are followed from the first opening.
- **Daily figures**: one snapshot per account and per day, with followers, posts, views or reach, likes, comments, shares and saves. Each figure keeps its source and the time it was read.
- **Overview**: totals, one card per network, the change over 7 or 30 days, a filter by network or account, charts over 7, 30 or 90 days, and a CSV export.
- **Calendar**: week and month views with a coloured tag and a filter per network. A project without any account can be planned too: its posts are drafts tagged with the networks you choose. Write a draft, schedule it, move it or cancel it until it is published. Posts created directly in the connected service are shown too, and so are those that [the project's own automations](#figures-from-your-agents) will publish.
- **Preview**: your Instagram grid, Facebook Page or TikTok profile as it is now, next to what it becomes with the planned posts. Drag a planned post to change its place, then save the new times to the calendar.
- **Brand**: the art direction of the project: colours with their contrast ratios, fonts, logos and avatars, tone, writing rules and examples of posts to write or to avoid. The first opening fills it from the project's folder, its [brand documents](#brand-documents) first; you change everything afterwards. Its second view is the project's [design bible](#design-bible).
- **Audit**: your last 20 posts ranked by engagement, views, reach or time, the formats, times and hashtags that work, and at least 3 recommendations written by the AI of your Noyau account every week. Each one shows the figures behind it.
- **Trends**: with nothing to set up, **Analyze trends** finds what works now on each network the project posts on: formats of the whole network (an animation style, a meme template, a sound, a hook) and what works in its niche, each with why, dated sources and one post idea that **Add to calendar** turns into a draft. It runs again every week unless switched off. Below, optional topics to follow: subjects and ways of posting, hashtags and sounds of the project's niche, read every day. The topics come from the [brand documents](#niche) or from you: up to 6, with up to 10 competitors or media to follow. Each trend shows its date and links to the posts it comes from.
- **Connections**: the services that read figures and publish: [Zernio](https://zernio.com) for every network, [Buffer](#buffer) to publish and read the results of its posts, [LinkedIn](#linkedin) to publish on your own profile, [Instagram](#instagram) to read your figures and publish on your own account, [Facebook](#facebook) for your Pages, [Threads](#threads) for your own account, and [official read-only sources](#read-only-services) for YouTube and X. Each project has [its own keys, or shares those of another](#connections-per-project). [Others can be added](#add-a-service).

## Install

In Noyau, open **Administration › Plugins › Install › Git** and paste `https://github.com/getnoyau/noyau-plugin-social`. The minimum Noyau version is in `noyau-plugin.json`; installation tells you if yours is too old.

Then open **Social** in the sidebar:

1. Choose a project.
2. In **Connections**, connect a service. [Zernio](https://zernio.com) reads the figures and publishes; [Buffer](#buffer) publishes and reads the results of its own posts; the [read-only services](#read-only-services) only read. For Zernio, paste an API key. Read access is enough for the figures. To schedule posts, the key also needs write access to posts.
3. In **Accounts**, confirm the accounts found, or add one by hand. A project whose agents already list its accounts starts with them. Accounts already in a project are linked to a connected service when the handle is the same; a link you chose, or **Not linked**, is never changed. When two connected services serve the same account, choose which one gives the figures and which one publishes.
   An agent can also ask to add or remove accounts, when your version of Noyau can do it: Noyau shows you what each one changes, such as the figures that would be deleted or a paid service that would read it, and nothing is saved until you accept. If accepting would now delete or bill more than you read, nothing is saved and Noyau asks again.

The first figures arrive within a minute. Zernio also gives the last 90 days, so the changes show at once when it has them.

## Where the figures come from

| Source | Used for |
|---|---|
| Connected service | Accounts linked to one of its accounts: every figure it has, day by day. With Zernio, follower counts need a plan with analytics. Buffer has none at all: they then come from one of the two sources below. |
| File of your agents | Accounts found in the file that the project's agents write (see below): every day it holds, with the label **From your agents**. Used when no connected service gives the figure. |
| Entered by hand | [Reddit](#reddit) only: what you type for a day. |
| Public profile page | Accounts that are not linked: the follower count only, when the site shows it and its `robots.txt` allows reading. In practice, Telegram channels and groups, TikTok profiles and most YouTube channels. |

Instagram, Facebook, Threads and LinkedIn do not allow their public pages to be read this way, and some YouTube channel pages are too large. Link those accounts to a connected service, or let your agents write their figures: **Accounts** gives ready-made instructions to copy for them. The plugin never signs in to a network and never works around a protection.

### Reddit

Reddit does not allow automatic reading, so Social never opens its pages or its API, and says so on the account. You can still follow a profile (`u/atlas`) with the others:

- **By hand**: in **Accounts**, choose **Enter figures**, then the day, the followers, and the views, upvotes and comments of that day. Leave empty what you do not know. Saving a day again replaces it, and saving it empty deletes it. The last 30 days can be filled.
- **By your agents**: in [their file](#figures-from-your-agents), with figures a person gave them. For the same figure of the same day, yours comes first.

Social does not publish on Reddit, by itself or through Zernio: a post for Reddit stays a draft. Its comments are prepared in **Comments**, as before.

## Connections per project

A service can hold several connections, each with its own key and name. **Connections** shows what the chosen project uses:

- **The first key** of a service serves every project that does not choose. Tick **Use this key for this project only** to keep it for one.
- **Connect Zernio**, **Instagram**, **Facebook**, **Threads**, **YouTube**, **X** or **LinkedIn** lets an agent create the key in your own browser, when your version of Noyau can do it. Noyau asks you first, checks the key and seals it for this project. **I already have a key** opens the form.
- **A YouTube key is in this project's vault**: when your version of Noyau says so, **Accounts** and **Connections** suggest to connect it. Nothing is connected or followed before you tap, and a suggestion you close does not come back in that project.
- **YouTube is connected**: a YouTube or X key reads any account, so Social has to know which one is yours. With no account of that network followed yet, **Find accounts** puts the project's own first, already ticked: the one its comments use, or the one its Noyau playbook made (with a version of Noyau that tells it). **Accounts** and **Connections** show the same account with one button to add it. When nothing says which one it is, both ask for its handle.
- **Add a separate key** gives the project its own connection. **Use for this project** takes, in one click, the one of another project. **Stop using** leaves the project without one.
- A project reads figures, posts and trends, and publishes, only through the connection it uses. Accounts are linked again by their handle when it changes.
- A scheduled post stays with the connection that holds it, even after a change. It can still be moved or cancelled in the calendar.
- **Disconnect** deletes the key, and names the other projects that lose it. They are never moved to another key.
- A connection is named after its first account; you can rename it. Social keeps 20 keys at most.

An agent that connects a service without naming a project sets the first key. The route `PUT /connections/<service>` also takes `project`: the key is then for that project alone.

## Buffer

[Buffer](https://buffer.com) publishes on Instagram, TikTok, X, YouTube, Facebook, LinkedIn and Threads. Its free plan is enough to start. In Buffer, open **Settings › API**, create a key and tick these permissions, then paste the key in **Connections**:

| Permission | Why |
|---|---|
| `account:read` | List your channels. |
| `posts:read`, `posts:write` | Show the posts in the calendar, and schedule, move or cancel them. |
| `assets:read`, `assets:write` | Send the photos and videos of your posts. |
| `insightsRead` | Read the results of the posts. |

When one is missing, Social names it.

- **Figures**: views, reach, likes, comments, shares and saves of the posts sent with Buffer, over 31 days on a free plan. They start on the second day, because Buffer only gives the running total of each post. A figure that a network did not report stays unknown.
- **Followers**: Buffer does not give them. Social says so and never shows 0. Connect another service for the same account, or let your agents write them.
- **Requests**: a free plan allows 150 requests in 15 minutes, 600 a day and 1,000 in 30 days for each channel, up to 3,000. Tools that use the same Buffer account share them. Social counts its own, keeps what it last read, and stops before the limit so that Buffer never uses your credits. **Refresh** reads again.
- **Queue**: a free plan holds 10 scheduled posts for each channel. When it is full, Social says so and the post stays a draft.
- **Files**: 100 MB at most, and 15 MB for a GIF. Buffer deletes after 7 days a file that no post uses: add it again then.
- **TikTok**: Buffer publishes directly and for everyone. It has no inbox.
- **Which account a channel is**: Social goes by the address Buffer gives, never by the channel's name, which another account can have too. When Buffer gives no address, Social says so and you choose the channel yourself in **Accounts**. A link made earlier, by Social 0.9.0 or older, is never undone: when the address does not confirm it, **Accounts** shows **Check this link** until you confirm or change it, and remembers your answer.
- A personal Instagram account and a Facebook group only get a reminder from Buffer, so Social does not schedule there.

## LinkedIn

Social publishes on LinkedIn with a token of your own LinkedIn app. The token generator of the app gives it, with these permissions:

| Permission | Why | How to get it |
|---|---|---|
| `openid`, `profile` | Know whose token it is. | The product **Sign In with LinkedIn using OpenID Connect**, open to every app. |
| `w_member_social` | Publish on your own profile. | The product **Share on LinkedIn**, open to every app. |
| `w_organization_social`, `r_organization_admin` | Publish on the company Pages you manage. | The product **Community Management API**, which LinkedIn gives after a review. Without it, only your profile is offered. |

- **Linking**: a company Page is linked by its address. LinkedIn does not give the address of your profile: choose it once under **Accounts › Edit › LinkedIn account**.
- **Time**: LinkedIn cannot plan a post, so Social keeps it and sends it itself, up to 15 minutes after its time, while Noyau is running. After 6 hours it is too late: the post is not sent and Noyau tells you.
- **Once only**: when LinkedIn does not confirm a post, Social never sends it again. It tells you to look at the account first.
- **Disconnecting** deletes the posts waiting for LinkedIn. Replacing the key keeps them.
- **Files**: up to 9 images, or one video, sent to LinkedIn as soon as you add them. They belong to one account. A company Page takes images only, and documents cannot be sent.
- **Figures**: none. LinkedIn gives them only after a review. Connect Zernio, or let your agents write them.
- A token lasts about 60 days and Social cannot renew it. Create another one and choose **Replace key**.

## Instagram

Social publishes on your own professional account with a token of your own Meta app, without another service. The same token reads the figures. Without the right to publish, it reads them only, and **Connections** says **Figures only**.

| | Unified Login | Instagram Login |
|---|---|---|
| Permission to add | `instagram_content_publish` | `instagram_business_content_publish` |
| Photo | JPEG, at a public address | JPEG, at a public address |
| Reel | From the project's files, or at a public address | At a public address |
| Carousel of 2 to 20 | Photos at a public address, videos as above | Photos and videos at a public address |

- **Files**: Meta only takes a photo from a public address: add it by link. With Zernio connected, a file from your device or the project is stored there first. A video from the project's files is sent to Instagram itself: 100 MB at most, MP4 or MOV, 3 seconds to 15 minutes.
- **A video from your device** must be in the project's files first: Instagram takes a video together with its text, so Social sends both close to the time of the post.
- **Time**: Social prepares the post up to 20 minutes ahead and publishes it up to 15 minutes after its time, while Noyau is running. After 6 hours it is too late: the post is not sent and Noyau tells you.
- **Once only**: when Instagram does not confirm a post, Social reads whether it arrived and never sends it again.
- **Limit**: Social reads Instagram's own limit of posts in 24 hours before each post. When it is reached, the post waits.
- **Development mode**: while your Meta app is in this mode, only people with a role on it see the posts.
- **With Zernio or Buffer** too, they keep publishing for the account. Choose Instagram in **Accounts › Edit** to publish with your own key.
- It follows [Meta's documentation](https://developers.facebook.com/documentation/instagram-platform/content-publishing). It has not been tried on a real account yet.

## Facebook

Social publishes on the Pages you manage with a token of your own Meta app, without another service. Add the permission `pages_manage_posts` to the ones that read the figures. Your role on the Page must allow you to create content. Without this right, Social reads the figures only.

- **Pages of a business portfolio**: Facebook may leave them out of the list of your Pages. Social then reads the ones your key names, 25 at most. Facebook does not say what your role allows there, so Connections says that your first post will tell whether the key can publish.
- **Posts**: a text, a link (the first one of the text gets its preview), up to 10 photos, or one reel.
- **Files**: from the project's files or a public address. JPEG or PNG photos of 4 MB at most. A video is published as a reel: vertical MP4 or MOV, 3 to 90 seconds, 100 MB at most.
- **Time**: Facebook receives the post in advance and publishes it itself, even when this computer is off. It takes posts 29 days ahead: a later one is given to it then, while Noyau is running. A post less than about 10 minutes away is sent by Social itself, up to 15 minutes after its time.
- **Change, move, cancel**: Social deletes the post Facebook has, then gives it the new one. When Facebook does not confirm the deletion, nothing changes.
- **Once only**: when an answer is lost, Social looks for the post on the Page before anything else, and never publishes it twice. If it cannot tell, it asks you to look at the Page.
- **Disconnecting**: the posts Facebook already has are still published. The others are not. When Social cannot tell whether Facebook has a post, it asks you to look at the Page.
- **Development mode**: while your Meta app is in this mode, only people with a role on it see the posts.
- It follows [Meta's documentation](https://developers.facebook.com/documentation/pages-api/posts). It has not been tried on a real Page yet.

## Threads

Social reads the figures of your own Threads account, and publishes on it, with a free token of your own Meta app. It asks for these permissions and no other:

| Permission | Why |
|---|---|
| `threads_basic` | Know which account the token is for. Meta requires it. |
| `threads_manage_insights` | Read the followers, views, likes, replies, reposts and quotes. |
| `threads_content_publish` | Publish the posts you schedule. Leave it out and Social only reads. |

- **Your account must be a Threads Tester of the app**: in Meta's dashboard, **App roles › Roles › Add People**, then accept in Threads, in **Account settings › Website permissions**. Meta then asks for no review of the app.
- **Token**: the long-lived one, which lasts 60 days. Social renews its own copy. If the account is private, Meta asks for your agreement again after 90 days: create another token then.
- **Posts**: a text of 500 characters (an emoji counts for several), with 5 links at most, a photo, a video, or 2 to 20 of them together.
- **Files**: Meta only takes them from a public address: add them by link. With Zernio connected, a file from your device or the project is stored there first. JPEG or PNG photos, MP4 or MOV videos of 5 minutes at most.
- **Whether the key can publish**: Social says no when the permission is missing. Otherwise it says that your first post will tell.
- **Time**: Social prepares the post up to 20 minutes ahead and publishes it up to 15 minutes after its time, while Noyau is running. After 6 hours it is too late: the post is not sent and Noyau tells you.
- **Once only**: when Threads does not confirm a post, Social reads whether it arrived and never sends it again.
- **With Zernio or Buffer** too, they keep publishing for the account. Choose Threads in **Accounts › Edit** to publish with your own key.
- It follows [Meta's documentation](https://developers.facebook.com/documentation/threads). It has not been tried on a real account yet.

## Read-only services

Each one takes a key you create yourself, in **Connections**. Accounts you already follow are then linked by themselves. None of them can publish, except [Instagram](#instagram), [Facebook](#facebook) and [Threads](#threads) with a key that has that right.

| Service | Key | What it reads |
|---|---|---|
| Instagram | Access token for professional accounts, of one of [two kinds](#instagram-tokens). | The accounts of the token: followers, posts, and views, reach, likes, comments, shares and saves of each of the last 30 days. For the preview and the audit, the last 50 posts with the same figures. |
| Facebook | Token of a Page, or of a person who manages it. Permissions: `pages_show_list`, `pages_read_engagement`, `read_insights`. | The Pages of the token: followers, views and reach of each day, and the last 50 posts and 50 reels with their likes, comments and shares, the views and reach of the posts, and the plays of the last 25 reels. |
| Threads | Long-lived token of your account, with the [permissions above](#threads). | Your account: followers, and views, likes, replies and shares (reposts and quotes) of each of the last 30 days. |
| YouTube | Google Cloud API key with the YouTube Data API v3. Free, without any sign-in to YouTube. | Any channel: subscribers, videos, and views, likes and comments of the last 50 videos. |
| X | Bearer token of the official X API. X bills each read. | Any account: followers, posts, and views, likes, comments, shares and saves of its last 20 posts. |
| TwitterAPIs | API key of [twitterapis.com](https://twitterapis.com), which bills each read. | The same, without the number of posts. |

- **Facebook tokens** of a person last about 60 days, and Social cannot renew them: create another one when the account says so.
- **X** reads nothing until your app has prepaid credits. The token is accepted before that, and the account says what is missing.
- **Billed reads**: an account is read once a day at most. **Refresh**, or the same account in another project with the same key, shows the last answer for 20 hours.
- **Figures of a day**: YouTube, X and TwitterAPIs only give the running total of each post, and so does Facebook for likes, comments and shares. Social compares two readings, so views, likes and comments start on the second day, and count on the day they were read. A post that is too old to be in the last ones read is no longer counted.
- **Views and reach of a Page**: Meta ended `page_impressions_unique` and `post_impressions_unique` in June 2026. Social reads the [media views](https://developers.facebook.com/docs/graph-api/reference/insights) that took their place, ads included. Facebook gives them for a finished day, and for a Page with 100 likes or more. It does not give the reach of a reel. What is missing is said on the account.
- YouTube channels with an old `youtube.com/c/` address must be entered with their @handle. Hidden subscriber counts stay unknown.
- When one figure cannot be read, the others are kept and the account says that some are missing.

### Instagram tokens

Meta has two kinds. Social recognises the one you paste, and both can be connected side by side.

| | Unified Login | Instagram Login |
|---|---|---|
| For | Every new Meta app. The app belongs to a business portfolio. | A Meta app that already had it. New apps cannot use it. |
| Permissions | `instagram_basic`, `instagram_manage_insights` | `instagram_business_basic`, `instagram_business_manage_insights` |
| Accounts | Every professional account you share with the app. No Facebook Page is needed. | One professional account. |
| Life | As chosen in the configuration of the app: without end by default. Social does not renew it. | 60 days. Social renews it 10 days ahead and keeps the new one sealed. |

- **Replacing one kind by the other** keeps the account, its link and its figures.
- **Messages**: the configuration that Meta makes for Unified Login also asks for the right to manage messages. Social never uses it. `instagram_manage_insights` is not in that configuration: add it with **Edit permissions**.
- A missing permission, a token without any Instagram account, and a token that has ended are each said in **Connections** or on the account.
- Unified Login follows [Meta's documentation](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login). It has not been tried on a real account yet.

## Figures from your agents

Agents or scripts that already collect figures can give them to Social, without any service. They write one JSON file in the project: `.noyau/plugins/noyau-social.json`, 2 MB at most. Social reads it at every update and on **Refresh**, and imports its whole history.

- The first time a project that never had accounts is opened in Social, the accounts of the file that have figures are added and read at once, 50 at most. The page says that they come from the project's agents until you change them.
- After that, nothing is added by itself, even if you removed every account. Accounts of the file that are not in the project are offered in **Accounts › Find accounts**, marked as coming from your agents; their figures are ignored until you add them.
- The first opening after an update of the plugin reads the file again without waiting for the next run. Accounts already read that day are not asked again.

When no source has the figures of an account, **Accounts › Have an agent collect them** gives this format as instructions to copy, with the accounts of the project.

```json
{
  "version": 1,
  "source": "Atlas metrics",
  "accounts": [
    {
      "network": "instagram",
      "handle": "atlas.app",
      "days": {
        "2026-01-30": { "followers": 1290, "views": 900, "likes": 61 },
        "2026-01-31": { "followers": 1300, "views": 1000, "reach": 800, "likes": 60, "comments": 10, "shares": 5, "saves": 5 }
      }
    }
  ],
  "posts": [
    {
      "network": "instagram",
      "handle": "atlas.app",
      "url": "https://www.instagram.com/p/abc/",
      "at": "2026-01-29T18:00:00Z",
      "media": "video",
      "text": "How we plan a release week #shipping",
      "views": 4000,
      "likes": 280
    }
  ],
  "planned": [
    {
      "network": "instagram",
      "handle": "atlas.app",
      "at": "2026-02-03T18:00:00+01:00",
      "title": "Release notes of February",
      "media": "image",
      "automation": "Release notes",
      "url": "https://atlas.example/releases/february"
    }
  ]
}
```

- `network`: `instagram`, `tiktok`, `x`, `youtube`, `facebook`, `linkedin`, `threads`, `telegram` or `reddit`. `handle`: as in **Accounts**; upper and lower case do not matter.
- `days`: UTC dates. `followers` is the count on that day. `views`, `reach`, `likes`, `comments`, `shares` and `saves` are what the account gained that day, never running totals. All of them are optional: leave out what is not known, never write 0 instead.
- A day written again replaces the earlier one. A day taken out of the file stays in the history. The last 400 days are kept.
- `posts`, optional: the latest known figures of each post, for the audit. `at` is a date with its time, `media` is `video`, `carousel`, `image` or `text`, and `text` is the caption, used for hashtags and advice.
- `planned`, optional: the posts that the project's own automations will publish within a year, 500 at most, the nearest first. The **Calendar** shows them read only, marked as automatic.
  - `network`, `handle`, `at` and `title` are required. `at` is a date and time with its offset, such as `+01:00` or `Z`. `title` is what the calendar shows, 300 characters at most.
  - `media` is `video`, `carousel`, `image` or `text`. `automation` names what will publish the post, 80 characters at most. `url` is an `https://` link to open from the calendar.
  - An entry that is incomplete, past, further than 30 days away or for an account that is not in the project is left out; the others stay. An entry disappears when its time has passed, and the post listed in `posts` then takes its place.
- `source`: a short name shown next to the accounts, 40 characters at most.
- Figures are whole numbers. Entries with another type, an unknown network, a date in the future or a link that is not `https://` are left out.

Write the file somewhere else first, then rename it into place, so that Social never reads half of it. After 3 days without a change, Social says that the figures are old.

## Brand documents

The **Brand** page is filled from the Markdown or text documents that describe the brand, such as `brand.md`, `brand-guide.md`, `style-guide.md` or `charte.md`, then from the project's style sheets. Headings, in English or French, say what each part is:

```markdown
# Atlas brand

## Tone of voice
Calm and direct.

## Writing rules
- One idea per post

## Do
- Show the product in the first second

## Avoid
- Promise what is not released

## Fonts
- **Space Grotesk** (500, 700): titles

## Colours

### Logo
- Violet `#7c3aed`
- `#e2be70`

### Dark theme
`#111315` `#f7f5f0`
```

- **Texts** follow the documents until you edit them. A text you changed or emptied is never touched again.
- **Colours**: every `#RRGGBB` under a colours heading, 100 at most, grouped by sub-heading. The other words of the line are its name. A colour written in two groups is kept in the first one.
- **Fonts**: `- **Family** (weights): use` under a fonts heading.
- What you remove does not come back. What you add stays.
- **Niche**: fills **Trends**, see below.
- The folder is read again when you open the page, if the last reading is more than a day old or the plugin was updated. **Read again** does it at once.
- Noyau gives Social 4 documents at most, with the first 12,000 characters of each.

### Design bible

**Brand** has a second view, **Design bible**: the visual world of the project on one page, with its palette, fonts, characters, key images, logo and usage rules. It shows `docs/design-bible.md`, a file written by an agent of the project or by you, and the images it cites. Without that file, the page gives the instructions to hand to an agent.

- **Headings** carry the meaning, in English or French: `Palette`, `Typography`, `Characters`, `Logo`, `Do`, `Don't`. Any other heading is shown as written. A `###` under `Characters` is one character, with a sheet of its own.
- **Colours**: a table with a `Hex` column, and `Colour`, `Role` and `Note` when useful, in any order. The page computes the contrast on white and on black.
- **Fonts**: a table with `Font`, `Weights`, `Use` and `Note`.
- **Images**: `![caption](path)`, with a path relative to `docs/`. PNG, JPEG, WebP, AVIF, GIF or SVG, 8 MB at most each, 60 at most, inside the project and not hidden. The page lists those it cannot show, with the reason. Press an image to enlarge it.
- 60,000 characters at most. The page never changes the file: correct it, then **Read again**.
- Noyau draws each image before Social receives it, so an SVG arrives as pixels.

### Niche

A `Niche`, `Topics`, `Trend topics`, `Sujets` or `Thématiques` heading, at any level, fills the **Trends** page the first time it is opened, then each time the documents are read again:

```markdown
## Niche
- Piano
- Sheet music
- Learn piano

Language: English
Follow: t.me/pianonews, @rival.bsky.social, magazine.example
```

- Topics are list items, or one line separated by commas: 6 at most, one to three words and 40 characters each.
- `Language` (or `Langue`) takes a name or a code: English, French, Spanish, German, Italian or Portuguese.
- `Follow` (or `À suivre`) takes Telegram channels, Bluesky accounts and sites with a news feed, on the same line or as a list under it, 10 at most. One that cannot be read is named on the page and tried again the next day.
- What you change wins: a topic or an account you removed does not come back, and the language you chose stays. A topic taken out of the documents leaves the page, unless you typed it.

## How the figures are computed

- **Change in followers**: the latest snapshot against the one 7 or 30 days earlier. When that day is missing, the nearest earlier snapshot is used. Without one, no change is shown.
- **Engagement rate**: likes, comments, shares and saves of the last 7 days, divided by the views of the same days, or by the reach when the network reports no views. Days without views do not count. The change compares it with the same rate 7 or 30 days earlier.
- **Totals**: the change only counts accounts that have a figure on both dates.
- **Followers chart**: an account whose figures start later counts with its first known value on the days before, so that the line only moves when an audience does. The chart says which accounts are measured since when. A missed day keeps the last value. Views, likes and other daily figures are never filled in.
- Days follow UTC. A figure with ≈ was rounded by the site.

## How the audit works

- It reads the posts of the last 90 days from the connected service, once a day after you first open the page. Promoted posts are left out.
- **Engagement**: likes, comments, shares and saves of a post, divided by its views, or by the people reached when the network gives no views. **vs usual** compares it with the median post of the same account, so that networks can be ranked together.
- Posts less than two days old are ranked and marked as still growing, but do not count in the formats, times and hashtags. A group of fewer than 3 posts is marked as too small.
- Recommendations need 5 posts with figures. The AI receives the figures above and the start of each post, plus the tone, rules, examples and colours of the Brand page. A recommendation that does not cite one of these figures is not shown.

## Where the trends come from

### Channel trends

1. **Niche**: the AI reads the project's brand documents, the site they name, its accounts and their recent posts, and writes one sentence. You can correct it; yours is kept until you clear it.
2. **Each network** the project has accounts on: the AI searches public pages (articles, public trend reports, public posts) with Noyau's web search, never signed in, for sources of the last 120 days. It gives up to 3 formats of the whole network and up to 3 of the niche. **AI used for research** chooses which AI searches, for the button and the weekly run of the project: Codex by default, or Claude, among those connected to this Noyau. Neither can do anything but search and read public pages. When the chosen one has no quota left, the other searches, and each card says which one did. Antigravity is not offered: it cannot be limited to web search. Without this choice in Noyau (0.364 and before), Claude searches.
3. **Checked here**: every source is read again by this plugin. A finding is kept only with at least one source that answers and shows a date; a post on the network itself, which its site does not let robots read, is kept as an example next to it and marked as not read. A network that cannot be read publicly says so on its card.
4. **Kept**: findings stay with their date. A network that fails keeps what the last search found.

### Topics to follow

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
- **From the project** adds an image or a video of the project's shared files, the ones of its Files page. The post only names it: the file is sent to the service when you schedule, so it must still be there. No service is needed to choose it.
- A project without accounts has the same calendar. Its posts are drafts tagged with networks. When an account of a tagged network is added, opening the draft chooses it; with several, you choose. A post with a network that has no account cannot be scheduled.
- **TikTok** posts go to your TikTok inbox with Zernio, where you finish them. To publish directly, choose it in the post and confirm.
- The states are read again while the calendar is open, and every 15 minutes in the background. When a network refuses a post, Noyau sends you a notification that opens it.

## Permissions

| Permission | Why |
|---|---|
| `projects:read` | List your projects. |
| `projects:links` | Find profile links in a project's folder. The plugin receives the links, not the files. |
| `ai:complete` | Write the recommendations of the audit, group the posts of the trends and find the project's niche. Noyau's administrator can turn it off. |
| `ai:web` | Let the AI search public web pages for the channel trends, with no other tool and no sign-in. |
| `projects:brand` | Fill the Brand page with the colours, fonts, logos and brand documents of a project, and show its design bible. The plugin receives the result, not the files. |
| `projects:data` | Read the file your agents write for Social in a project. |
| `secrets:account` | Keep the keys of your services sealed. They are never sent back to the page. |
| `schedules` | Take the daily snapshots, check the posts whose time has come, and prepare the audit and the trends. |
| `notifications` | Tell you when a planned post was not published. |
| `files:device` | Receive the photos and videos you pick for a post. |
| `projects:files` | Show the images and videos of a project's shared files, and use the ones you choose for a post. Read only. |
| `media:thumbnail` | Make small images for the grid and the files of a post. |
| `storage:large` | Keep more than a year of figures, the posts and their small images. |
| `web:read` | Read public profile pages, and the public posts of the trends. |
| `network:api.zernio.com` | Read your figures from Zernio, and send it the posts you schedule. |
| `network:graph.instagram.com`, `network:graph.facebook.com`, `network:www.googleapis.com`, `network:api.x.com`, `network:api.twitterapis.com` | Read your figures from the read-only services you connect. Nothing is sent there before. |
| `network:graph.facebook.com`, `network:graph.instagram.com`, `network:rupload.facebook.com` | Send the posts you schedule on Instagram and Facebook, and their files. Nothing is sent there before you connect a key that can publish. |
| `network:graph.threads.com` | Read the figures of your Threads account and send the posts you schedule there. Nothing is sent there before you connect a Threads key. |
| `network:api.buffer.com`, `network:uploads.buffer.com` | Send the posts you schedule and their files to Buffer, and read their results. Nothing is sent there before you connect it. |
| `network:api.linkedin.com`, `network:www.linkedin.com` | Send the posts you schedule on LinkedIn, and their files. Nothing is sent there before you connect it. |
| `network:media.zernio.com`, `network:*.r2.cloudflarestorage.com` | Send files to Zernio and show them. |
| `network:` hosts of Instagram, Facebook and TikTok images | Show the images of your recent posts. |

Accounts, figures, posts and the key belong to your Noyau account. Other people on the same Noyau do not see them.

## Add a service

A service is one file or folder in `lib/providers/`, listed in `PROVIDERS` in `lib/providers/index.js`. Nothing else in the plugin names a service. It declares what it can do in `can`; the rest of the plugin only asks for that.

| `can` | Functions of the client |
|---|---|
| always | `verify()` throws when the key is refused. `accounts()` → `[{ id, network, handle, name, group, followers, lost }]` |
| `stats` | `stats(ids, from, to)` → `{ rows: [{ account, date, followers, posts, views, reach, likes, comments, shares, saves }], limited }`. Leave out what the service does not know; never send 0 instead. At most 25 accounts and 90 days are asked at once. Also possible: `totals`, `{ [id]: [{ id, at, views, … }] }`, the running totals of posts, from which the plugin computes each day; `lacking`, `{ [id]: text }`, which figures the service does not give for an account and why; `errors`, `{ [id]: { message, code } }`; `partial`, the ids with some figures missing. |
| `publish` | `check(post)` → `[{ network, message }]`, `schedule(post, attempt)`, `change(post)`, `cancel(remoteId)`, `find(ownId)`, `one(remoteId)`, `list(links, from, to, { own })` |
| `media` | `upload({ id, name, type, size }, { links })` → public `https://` address of a file picked on the device |
| `posts` | `profile(id)` → `{ name, avatar }`, `posts(id, limit)` → `[{ id, text, at, url, picture, kind }]` |
| `insights` | `insights(id, from, to)` → `[{ id, at, url, text, format, views, reach, likes, comments, shares, saves }]`, without promoted posts. `format` is `video`, `carousel`, `image` or `text`. |
| `trends` | `sounds(id, network)` → `[{ id, title, by, url }]`, `hashtag(id, network, tag)` → `[{ id, text, at, url, score, format }]`. Both answer `null` when the network gives nothing like it. |

Other fields of a service:

- `byHandle: true`: it reads any account by its handle. `accounts()` answers `[]`, and `stats` receives handles.
- `paid: true`, with `byHandle`: it bills each read. An account is asked once a day at most.
- `missing`: what to say of an account of its networks that it does not have.
- `holds: true`: it cannot plan a post. `lib/outbox.js` keeps the posts and sends them at their time.
- `handsOver: true`, with `holds`: it plans posts itself once they are close enough. `lib/outbox.js` gives them to it (`there`). `timeNote` says it in the editor.
- `asksRight: true`: a key may read without being allowed to publish. `accounts()` then gives `publishes` for each one, `true`, `false` or `null` when it is not known (`lib/providers/publish-right.js`). `publishNote` and `publishHint` are what the page says in the first two cases.
- `creates: true`: Noyau has an agent that knows how to create its key. Also `create` in `noyau-plugin.json`.
- `followers: false`: it has figures but never the number of followers. Those then come from the public page or the agents' file.
- `renew(ctx, key, now)` → `{ key, expiresAt }`: a key with an end date, renewed 10 days ahead.

`lib/providers/read.js` holds what read-only services share. Every service is also listed in `contributes.connections` of `noyau-plugin.json`, so that an agent can ask you to connect it.

A planned post comes back as `{ remoteId, ownId, status, text, at, media, results }`. `status` is `draft`, `scheduled`, `approval`, `publishing`, `published`, `failed` or `cancelled`. `attempt` is the same when the same post is sent again: use it as the idempotency key.

A service that publishes may also have:

- `takesFile({ type, file })` → `true` when it sends a file of the project itself, near the time of the post. The post then keeps the name of the file instead of an address, and `project` comes with it.
- `several(remoteIds)` → a `Map` of planned posts by `remoteId`, `null` for a deleted one: `one` for many posts in one request.
- `parts(remoteId)`: the ids of the service's own posts, when one post of the calendar is several there. `own`, given to `list`, holds the `remoteId` of every post of the calendar, to put them together.

`links`, given to `upload`, holds the service's ids of the accounts the file is for.

An error shown to the user has a `statusCode` and a `code`: `key`, `access`, `busy`, `down`, or `unsure` when a write may or may not have worked. Never include the service's own text: it can hold private details. Four more fields, all optional:

- `issues`, `[{ network, message }]`: why each network refused the post, when the service only checks it on arrival.
- `reason`, on `unsure`: the error the service did give, shown before the advice to check the calendar.
- `explained: true`, on `busy`: the message says what happened and is shown in the calendar.
- `known`, on an error of `list`: the posts of its last answer, shown meanwhile.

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
npm test           # unit tests, with fake services
npm run build      # builds ui/ from ui-src/
```

Browser tests install the plugin in a separate Noyau server with fake services. Place this repository inside a built Noyau checkout, in `.plugin-social/` for example, then run from that checkout:

```sh
npx playwright test --config .plugin-social/e2e/playwright.config.mjs
```

| Folder | Role |
|---|---|
| `server.js`, `lib/` | Routes and the daily task, run in Noyau's isolated process. |
| `ui-src/` | React source of the page. `ui/` is its readable build. |
| `test/`, `e2e/` | Unit and browser tests. |

## Licence

MIT. Network marks come from [Simple Icons](https://simpleicons.org) (CC0) and belong to their owners.
