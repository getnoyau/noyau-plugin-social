# Trial reels, comments and inbox

Status: **proposal, nothing is built**. Work starts only after the maintainer approves this document.
Research date: 25 December 2026. Every fact marked [n] points to a source at the end.

## Goal

1. Plan and publish Instagram trial reels from the calendar, and follow their results.
2. Propose useful comments on other accounts' posts in the project's niche. A person approves each one.
3. Read the comments and private messages the project's accounts receive, with suggested replies that a person approves or edits.

One rule holds everywhere: **nothing is sent to a social network without a person approving that exact text.** There is no "approve all", no auto-reply, and no setting to turn this off.

## What the platforms allow

"One tap" means Social sends the text after approval. "By hand" means approval copies the text and opens the post, and the person pastes it.

| Network | Trial reels | Comment on others' posts | Reply to comments on our posts | Private messages |
|---|---|---|---|---|
| Instagram | Yes [1][2] | By hand: the API takes comments only on our own media [4] | One tap | One tap, within 24 h of the person's last message [6] |
| TikTok | – | By hand: official comment endpoints cover our own videos; Zernio says commenting elsewhere "is not confirmed to work" [4][12] | One tap, TikTok for Business connection | Not for accounts registered in the EEA, Switzerland or the UK; elsewhere, replies only, 10 messages within 48 h [7] |
| X | – | By hand: since 23 February 2026 the API refuses a reply unless the author mentioned or quoted us [8][9] | One tap, billed per call | One tap, billed; encrypted X Chat messages are invisible [10] |
| YouTube | – | **One tap** | One tap | None: YouTube has no messages |
| Threads | – | One tap **to be confirmed** by a real test [13] | One tap | None in the API |
| Facebook | – | By hand until a real test: Zernio accepts it, Meta documents only Pages we manage [4][14] | One tap | One tap, within 24 h |
| LinkedIn | – | By hand: no way to find posts, and automated commenting is banned [15][16] | One tap, **without AI suggestion** [17] | None: closed to third-party apps [18] |
| Telegram | – | – | None: the API has no comments | Out of scope: Zernio only sees channels and groups, not private messages |

Consequence for request 2: a comment sent by Noyau is possible for certain on YouTube only, probably on Threads. For Instagram, X and TikTok, no official route exists. Driving a browser instead is excluded: X forbids "scraping, browser automation, or unofficial methods" [9], LinkedIn bans bots that comment [16], TikTok forbids scripts that bypass its systems [19], and the account at risk is the project's own.

## Zernio or direct APIs

Version 1 uses **Zernio only**. It is already connected, needs no app review from us, and requires an `Idempotency-Key` on comments, replies and messages, so a retry never sends twice [4].

| Need | Zernio | Direct API |
|---|---|---|
| Trial reels | `trialParams.graduationStrategy` | `trial_params` with `instagram_business_content_publish`; no review for our own account (Standard Access) [1][5] |
| Instagram and Facebook replies and messages | Included | No review for accounts that have a role on the app; Advanced Access (review and business verification) for anyone else's [5][6] |
| YouTube comments | Included, 50 quota units each from Zernio's shared Google project | OAuth sign-in with `youtube.force-ssl`; 10,000 units a day. The API key Social uses today only reads [20] |
| Threads | Included | Keyword search over public posts needs app review; without it, only our own posts [13] |
| X | Included, X's rates without markup | Same rates, our own app |
| LinkedIn | Included | Writing is open; reading comments needs a restricted permission [15] |
| TikTok | Included with the Business connection | App approval |

Costs: comments and replies are free on Zernio, 10,000 messages a month are included, then $1 per 10,000 [11]. X is billed by X: about $0.005 per post read, $0.010 per message read, $0.015 per message or post sent, $0.200 for a post with a link [10]. X is therefore **off by default** and shows its rates before it is turned on.

## 1. Trial reels

**Facts**
- Needs a public account with at least 200 followers (professional) or 1,000 (personal), eligible for recommendations [2]. Publishing by API needs a professional account.
- `MANUAL`: a person shares it with everyone, in the Instagram app only. `SS_PERFORMANCE`: Instagram does it when the reel performs well [1].
- **No API says whether a reel is a trial or has graduated** [3], and none can graduate it.
- Publishing quota: 100 API posts per rolling 24 hours on one part of Meta's page, 50 on another [1]. Social reads the live quota instead of assuming it.
- No official daily limit for trials was found. About 20 a day is widely reported, not documented [21]. Zernio reports that Instagram often refuses trials on one account for about a day [3].
- Instagram may limit the reach of a trial that repeats content already shared [2]. Nine a day means nine different videos.

**Behaviour**
- The post editor gets **Trial reel** for one Instagram video, with "I decide when to share it" (default) or "Instagram shares it if it does well".
- Daily maximum per account: 3 by default, up to 9, at least 60 minutes apart. The calendar shows the count and refuses the next one with the reason.
- **Plan several**: choose up to 9 videos, each with its own caption, and get proposed times to check before scheduling.
- A refused trial is never published as a regular reel. After a refusal, the account's other trials pause for 24 hours, stay in the calendar and send one notification.
- A Trials view lists each reel with views, reach, likes, comments, shares, saves, average watch time and skip rate, compared with the account's usual trials.
- State is what we know: **Trial**, **Shared with everyone (marked by you)**, or **Automatic: Instagram does not tell us**. "Open in Instagram" leads to the reel, then "I shared it" records the date and keeps the figures from before it. Social never guesses a graduation.
- Trials stay out of the profile grid preview until they are marked as shared.

## 2. Comments on other accounts' posts

**Finding posts.** The existing niche and Trends search finds recent public posts by web search. YouTube search adds its own (100 searches a day [20]). Instagram hashtag search through Zernio is optional. X search is billed, so it is used only when X is on. A post that cannot be opened and read is not proposed.

**Writing.** The AI gets the post, the brand's tone and rules, and proposes a comment that answers that post. It must not:
- claim an experience, a purchase or an identity the project does not have;
- include a link, a call to follow, or the same sentence as an earlier comment;
- comment on tragedies, health, politics, minors or a personal dispute: such posts are skipped.

**Approving.** A queue shows one card per comment: the post, its author and date, why it was chosen, and the editable text. Actions are **Post** (or **Copy and open**), **Edit** and **Skip**, plus "Never this account". Cards expire after 48 hours. By-hand comments count only after the person confirms "Posted".

**Caps.** No platform publishes a safe number, so these are our own careful choices. Settings can lower them, or raise them up to the maximum.

| Network | Default a day | Maximum a day | How |
|---|---|---|---|
| YouTube | 5 | 15 | One tap |
| Threads | 5 | 15 | One tap after the real test, else by hand |
| Instagram | 5 | 15 | By hand |
| TikTok | 5 | 15 | By hand |
| X | 3 | 10 | By hand |
| Facebook, LinkedIn | 3 | 5 | By hand |

Also: 10 minutes between two sends, one comment per author every 7 days, and never twice on one post. A refusal for spam stops that network for 48 hours and notifies. Social never retries with a different text.

**Results.** Each sent comment keeps its link. Replies to it are shown where they can be read. Impressions brought by a comment are not available from any of these APIs, and Social says so instead of estimating.

## 3. Inbox

**Reading.** Comments and messages are read every 15 minutes by the existing schedule, and on demand. Zernio's comment lists can lag by 10 minutes [4]. A person sees one list, filtered by network, account and "to answer", with the post or conversation above the text.

**Suggesting.** Suggestions are written only when a person opens an item or asks for the list, using the brand's rules. Questions the project cannot answer from its own documents are marked "needs you", with no invented answer. Exceptions:
- **LinkedIn: no AI suggestion.** Its policy forbids using comments of people who are not users of the app to create content, even when they answer our post [17]. The comment is shown and the person writes.
- **Instagram and Facebook messages after 24 hours:** Meta keeps a 7-day window for replies written by a person [6]. The suggestion is off and the person types. After 7 days, sending is closed and the reason is shown.
- **X:** one reply per interaction, and only to people who wrote to us first [9].

**Sending.** One item at a time: **Send**, **Edit** or **Done without reply**. The window is checked again at sending. An unclear answer from Zernio is retried with the same idempotency key, never with a new one.

Daily maximum for replies: 50 per account by default, 200 at most. Hiding, deleting, liking, blocking, attachments and starting a conversation are out of scope.

## Safety and privacy

- Comments and messages come from strangers. They are given to the AI as quoted data, with no tools; the only output is a text that a person reads. Links in them are never opened by Social.
- The server enforces approval: a send needs the identifier of a card and the exact text shown. Agents can create proposals but have no route to approve or send them.
- Private messages stay with Zernio. Social stores the identifiers, state and text it sent, and drops the received text after 48 hours. LinkedIn allows social activity to be kept 48 hours at most [22].
- A read-only or restricted Zernio key shows what is missing instead of failing at sending.
- A project sees only its own accounts. Disconnecting an account deletes its queue and inbox copies.
- The README says today that Social never replies. That sentence changes with the first release that sends something.

## Delivery

Each step ships alone, after 0.6.0. No new Noyau permission is expected: `api.zernio.com`, schedules, storage, notifications and AI are already declared.

1. Trial reels.
2. Inbox: comments and replies.
3. Inbox: Instagram and Facebook messages, then X as an option.
4. Comments on other accounts' posts: by hand everywhere, one tap on YouTube, then Threads after its test.

## Acceptance criteria

- **Trials:** the request to Zernio always contains `graduationStrategy`, because without it the reel goes public to everyone [3]. The tenth trial of a day is refused. A refusal pauses the account and nothing is published as a regular reel. No state is shown that nobody confirmed.
- **Approval:** a send without an approved card, with a changed text, or from an agent is refused, each with a test. Two taps or a restart during sending produce one comment.
- **Caps:** they hold across restarts, time zones and two open windows. A spam refusal stops the network for 48 hours.
- **By hand:** no request is sent to Instagram, X, TikTok, Facebook or LinkedIn to comment on another account's post.
- **LinkedIn:** a test proves that no LinkedIn comment text reaches the AI.
- **Windows:** messages at 23 h 59, 24 h 01 and after 7 days behave as described.
- **Hostile text:** a comment that contains instructions changes nothing except a draft that a person reads.
- **Interface:** empty, loading, error, expired and refused states; `auditUi` returns `[]` at 390 and 1280 px in both themes; the queue works with one thumb on a phone.
- Automated tests use fake services. Real sends happen only with the maintainer present.

## Risks

| Risk | Level | Answer |
|---|---|---|
| Comments judged as spam, even when approved: Meta counts "manually or automatically" and restricts lower volumes when content repeats [23]; YouTube can remove a channel after 3 strikes [24] | Medium | Low caps, no links, no repeats, stop at the first refusal |
| Nine trials a day refused, or poorly distributed | Medium | Start at 3, raise after two weeks of results |
| An AI comment sounds false and hurts the brand | Medium | Editable text, strict writing rules, one at a time |
| The hand-pasted step is slower than the "one tap" asked for | Certain | Copy and open in one action; no official alternative |
| X changes its rules or prices again | Medium | X off by default, rates shown |
| Trial graduation unknown | Certain | The person marks it |

## Not verified

- Whether Zernio can comment on a stranger's post on Threads and Facebook. Needs one real comment.
- Whether a trial reel's figures arrive in Zernio like those of other reels. Needs one real trial.
- X's automation page and LinkedIn's live terms could change; the X help page blocks automated reading, so X's rules here come from its Developer Guidelines.

## Decisions for the maintainer

1. Accept "copy and open" where no official route exists (Instagram, X, TikTok, Facebook, LinkedIn)? Recommended: yes.
2. Trial reels: start at 3 a day and raise to 9 after two weeks? Recommended: yes.
3. Turn X on, with its cost per call? Recommended: not in version 1.
4. Allow real tests, with the maintainer present: one trial reel, one YouTube comment, one Threads comment?
5. In which country was the TikTok account created? Messages are impossible for the EEA, Switzerland and the UK.

## Sources

All read on 25 December 2026. The date in brackets is the page's own, when it gives one. (S) marks a page known only through search results.

1. Meta, [Content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/) and [IG User Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media.md)
2. Instagram, [About trial reels](https://help.instagram.com/1013292530224018)
3. Zernio, [Instagram platform fields and limits](https://docs.zernio.com/llms/platforms/instagram.txt); Meta, [Media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights.md), which has no trial field
4. Zernio, [Create comment](https://docs.zernio.com/v2/comments/create-comment) and [Comments API](https://docs.zernio.com/products/comments)
5. Meta, [Access levels](https://developers.facebook.com/docs/graph-api/overview/access-levels/) and [Comment moderation](https://developers.facebook.com/docs/instagram-platform/comment-moderation/)
6. Meta, [Instagram messaging](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api/); Zernio, [Instagram inbox](https://docs.zernio.com/platforms/instagram/inbox)
7. Zernio, [TikTok inbox](https://docs.zernio.com/platforms/tiktok/inbox)
8. X Developers, [announcement](https://x.com/XDevelopers/status/2026084506822730185) [23 February 2026] (S); Zernio, [X replies](https://docs.zernio.com/platforms/twitter/replies-quotes)
9. X, [Developer Guidelines](https://docs.x.com/developer-guidelines.md)
10. X, [API pricing](https://docs.x.com/x-api/getting-started/pricing); Zernio, [X inbox](https://docs.zernio.com/platforms/twitter/inbox)
11. Zernio, [Inbox pricing](https://docs.zernio.com/pricing/inbox)
12. TikTok, [API for Business](https://business-api.tiktok.com/gateway/docs/index?identify_key=c0138ffadd90a955c1f0670a56fe348d1d40680b3c89461e09f78ed26785164b&language=ENGLISH&doc_id=1735713875563521) (S)
13. Meta, [Threads keyword search](https://developers.facebook.com/docs/threads/keyword-search/) and [announcement](https://developers.facebook.com/blog/post/2024/12/09/discover-ideas-with-the-threads-api/) [9 December 2024] (S): replies are possible to posts found by search; an arbitrary post is not mentioned
14. Meta, [Pages comments](https://developers.facebook.com/documentation/pages-api/comments-mentions) (S)
15. LinkedIn, [Comments API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api?view=li-lms-2026-11) [30 April 2026]
16. LinkedIn, [User Agreement, 8.2](https://www.linkedin.com/legal/user-agreement) [3 November 2025]
17. LinkedIn, [Developer AI Policy](https://learn.microsoft.com/en-us/linkedin/marketing/developer-ai-policy?view=li-lms-2026-11) [14 January 2026]
18. Zernio, [LinkedIn inbox](https://docs.zernio.com/platforms/linkedin/inbox)
19. TikTok, [Integrity and authenticity](https://www.tiktok.com/community-guidelines/en/integrity-authenticity) [24 September 2026]
20. Google, [YouTube quota costs](https://developers.google.com/youtube/v3/determine_quota_cost), [commentThreads.insert](https://developers.google.com/youtube/v3/docs/commentThreads/insert) and [Developer Policies](https://developers.google.com/youtube/terms/developer-policies), which require consent before each action
21. Editorop, [Trial reels](https://editorop.com/blog/instagram-trial-reels) [checked 25 October 2026] (S), not an official source
22. LinkedIn, [Restricted uses](https://learn.microsoft.com/en-us/linkedin/marketing/restricted-use-cases?view=li-lms-2026-11) [29 August 2025]
23. Meta, [Spam policy](https://transparency.meta.com/policies/community-standards/spam/) [26 June 2024 is the last change listed]
24. YouTube, [Spam policy](https://support.google.com/youtube/answer/2801973?hl=en)
