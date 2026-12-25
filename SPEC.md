# Trial reels, comments and inbox

Status: **proposal, nothing is built**. Work starts only after the maintainer approves this document.
Research date: 25 December 2026. Every fact marked [n] points to a source at the end.

## Goal

1. Plan and publish Instagram trial reels from the calendar, and follow their results.
2. Comment automatically on other accounts' posts in the project's niche, wherever an official route exists.
3. Answer automatically the comments and private messages the project's accounts receive.

Automatic means no approval queue. **Approve before sending** is an optional switch, per project and per kind (comments, replies, messages), off by default.

## Hard limits

These are not settings.

- Official APIs or Zernio only. No browser bot on other people's posts.
- No evasion: no proxies, no imitation of human timing, no several accounts for one voice. Sends are evenly spaced and never disguised.
- Only the brand's own accounts, connected by their owner.
- Daily caps per network, always at or below the documented limit where one exists.
- A relevance filter that skips when unsure.
- Never the same text twice.
- A pause button, and a log of every text sent.

## What the platforms allow

**Automatic comments on OTHER accounts' posts**

| Network | Possible through the official API? | Risk for the account |
|---|---|---|
| YouTube | **Yes, on any public video that accepts comments**, with `commentThreads.insert` [4][20] | **Medium to high.** High-volume, repetitive or deceptive comments that drive traffic are spam: 3 strikes in 90 days can end the channel [24]. The API also requires the user's "prior specific and express consent" to automated comments [20] |
| Threads | **Probably.** Meta allows replies to posts found by keyword search, after app review [13]. Through Zernio, commenting on a stranger's post is documented but untested by us [4] | **Medium.** Meta's spam rule covers manual and automatic activity, and lower volumes when texts repeat [23] |
| Instagram | **Only where we are @mentioned**, in a caption or a comment [25]. Never on another post [4] | Low: the author called us |
| X | **Only if the author mentioned or quoted us**, since 23 February 2026 [8] | Low in that case, one reply per interaction. High otherwise: unsolicited automated replies are banned [9] |
| Facebook | **Not documented.** Meta describes comments on the Page's own posts [14]; Zernio does not reply to Page mentions [25]. Off until a real test proves otherwise | Medium: same spam rule as Threads [23] |
| TikTok | **No.** The comment endpoints cover our own videos; Zernio says elsewhere is "not confirmed to work" [4][12] | High with any other method: scripts that bypass its systems lead to bans [19] |
| LinkedIn | **Technically yes, but forbidden when automatic.** The User Agreement bans automated commenting [16], and the AI policy asks for a person before AI text is posted [17] | High: restriction of the profile or page |

So automatic comments on strangers' posts are certain on **YouTube only**, and likely on Threads. On Instagram and X they are limited to people who mention us. On TikTok, Facebook and LinkedIn there are none. Social shows this in the settings instead of a switch that does nothing.

**Automatic answers on our own accounts**

| Network | Replies to comments | Private messages | Risk |
|---|---|---|---|
| Instagram, Facebook | Yes | Yes, within 24 h of the person's last message. The 7-day window is for replies written by a person [6] | Low |
| TikTok | Yes, with a TikTok for Business connection. TikTok can hide a comment without a reason [7] | Not for accounts registered in the EEA, Switzerland or the UK; elsewhere, replies only, 10 messages within 48 h [7] | Low |
| YouTube | Yes | None: YouTube has no messages | Low |
| Threads | Yes | None in the API | Low |
| X | Yes, one per interaction, billed | Yes, only to people who wrote first, with an easy way to stop [9]; billed; encrypted X Chat is invisible [10] | Low |
| LinkedIn | **No automatic reply and no AI suggestion** [16][17]. The comment is shown and a person writes | None: closed to third-party apps [18] | High if automated |
| Telegram | The API has no comments | Out of scope: Zernio only sees channels and groups | – |

## Zernio or direct APIs

Version 1 uses **Zernio only**. It is already connected, needs no app review from us, and requires an `Idempotency-Key` on comments, replies and messages, so a retry never sends twice [4].

| Need | Zernio | Direct API |
|---|---|---|
| Trial reels | `trialParams.graduationStrategy` | `trial_params` with `instagram_business_content_publish`; no review for our own account (Standard Access) [1][5] |
| Instagram and Facebook replies and messages | Included; mentions need an account connected with Facebook Login [25] | No review for accounts that have a role on the app; Advanced Access (review and business verification) for anyone else's [5][6] |
| YouTube comments | Included, 50 quota units each from Zernio's shared Google project | OAuth sign-in with `youtube.force-ssl`; 10,000 units a day, so 200 comments at most. The API key Social uses today only reads [20] |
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

## 2. Automatic comments

**Turning it on.** Off at installation. A person turns it on per project and per network, after reading the risk of that network and **five example comments written on real posts, none of them sent**. That choice is stored with its date and text: it is the specific, prior consent YouTube asks for. Whether YouTube accepts one standing consent for later comments is our reading, not something its policy says.

**Finding posts.** The existing niche search finds recent public posts on the web. YouTube search adds its own (100 searches a day [20]). Instagram and X use the list of mentions. A post that cannot be opened and read is skipped.

**Relevance filter.** A second AI pass, separate from the one that writes, answers yes, no or unsure to each question. Only "yes" everywhere sends:
- Is the post in the project's niche, less than 7 days old, and in a language the brand uses?
- Does the comment answer something said in this post, and would it still help a reader who never visits our page?
- Is it true, according to the project's own documents?
- Is it free of links, calls to follow, invented experience and invented identity?
- Is the subject safe? Tragedy, health, politics, minors and personal disputes are skipped.

**Never the same text.** A comment too close to any of the last 500 sent by the project is refused, by comparing words, not only exact text.

**Caps.** Where a platform documents a limit, ours is far below it. Elsewhere no safe number is published, so these are our own careful choices.

| Network | Default a day | Maximum a day | Documented limit |
|---|---|---|---|
| YouTube | 5 | 15 | 200 for a whole Google project, shared with Zernio's other customers [20] |
| Threads | 5 | 15 | 1,000 replies per 24 h [26] |
| Instagram mentions | 10 | 25 | None found |
| X mentions | 10 | 25 | One reply per interaction [9] |

Also: at least 30 minutes between two comments on one network, one comment per author every 7 days, never twice on one post.

**Stopping.** **Pause** is visible on every Social page, for one network or all. It is checked on the server just before each send, so nothing leaves after it. Social also pauses a network by itself and notifies:
- for 48 hours after a spam refusal, never retrying with another text;
- until a person looks, after a second refusal in 30 days, or when 2 of the last 20 comments were removed or hidden, where the API shows it.

**Log.** Every text sent, skipped or refused, with the post, author, time, network, reason, filter answers and link. It can be filtered and exported. A comment sent by mistake can be deleted from the log where the network allows it. Impressions brought by a comment are not available from any of these APIs, and Social says so instead of estimating.

## 3. Automatic answers

**Reading.** Comments and messages are read every 15 minutes by the existing schedule. Zernio's comment lists can lag by 10 minutes [4], so an answer can take about 25 minutes.

**Answering.** The same filter and log apply. An answer uses only the project's own documents and brand rules. One answer per comment, and Social stops after 3 automatic messages in a row in one conversation. These go to a **Needs you** list instead of getting an automatic answer:
- anything the documents do not answer;
- complaints, refunds, prices not in the documents, legal, health or safety questions, threats, distress, and people who seem to be minors;
- anyone who asks for a person or asks to stop: automatic answers end for that conversation;
- all LinkedIn comments;
- Instagram and Facebook messages older than 24 hours: a person types the answer, up to 7 days.

**Saying it is automatic.** The first automatic message of a conversation says so and tells how to reach a person. Meta asks for it where the law does [27], and the EU AI Act has required it since 2 August 2026 for systems that talk with people [28]. A legal adviser should confirm how it applies to public comments; Social never claims to be a person.

**Caps.** Replies: 50 a day per account by default, 200 at most. Messages: the same, below X's 1,000 per 24 hours. Starting a conversation, sending to a list, attachments, likes and blocking are out of scope.

## Safety and privacy

- Comments and messages come from strangers, and here no person reads the answer first. They reach the AI as quoted data, with no tools, no secrets and no access to other conversations. The output is plain text, checked by the filter and by fixed rules: no link, no e-mail address, no phone number, no text copied from the instructions.
- The server applies caps, spacing, pause and repeats. The AI and the agents cannot change them, nor turn the automatic mode on.
- Sending is recorded before the call, so a restart never sends twice. An unclear answer is retried with the same idempotency key.
- Private messages stay with Zernio. Social keeps identifiers, state and the text it sent, and drops received text after 48 hours, the limit LinkedIn sets for social activity [22].
- A project sees only its own accounts. Disconnecting an account stops its automatic mode and deletes its copies.
- The README says today that Social never replies. That sentence changes with the first release that sends something.

## Delivery

Each step ships alone, after 0.6.0. No new Noyau permission is expected: `api.zernio.com`, schedules, storage, notifications and AI are already declared.

1. Trial reels.
2. The shared engine (filter, caps, pause, log) with automatic replies to comments on our own posts.
3. Automatic comments on others' posts: YouTube, Instagram and X mentions, then Threads after its test.
4. Automatic messages: Instagram and Facebook, then X as an option.

Step 2 comes before step 3 so that the filter proves itself where the risk is low.

## Acceptance criteria

- **Trials:** the request to Zernio always contains `graduationStrategy`, because without it the reel goes public to everyone [3]. The tenth trial of a day is refused. A refusal pauses the account and nothing is published as a regular reel. No state is shown that nobody confirmed.
- **Off until chosen:** after installation or an update, nothing is sent until a person turns a network on. An agent cannot turn it on.
- **Filter:** on a fixed set of at least 100 written cases, no unsafe case is sent, and "unsure" always skips. The set runs in the tests.
- **Caps, spacing and repeats:** they hold across restarts, time zones and two runs at once.
- **Pause:** a pause during a run stops the next send, proven by a test.
- **Forbidden routes:** no request is ever sent to comment on another account's post on TikTok, Facebook or LinkedIn, nor on Instagram or X without a mention.
- **LinkedIn:** a test proves that no LinkedIn comment reaches the AI and no LinkedIn reply is sent automatically.
- **Windows:** messages at 23 h 59, 24 h 01 and after 7 days behave as described.
- **Hostile text:** comments that contain instructions, links or requests for secrets produce no send, or an ordinary answer without them.
- **Log:** the number of lines sent equals the number of requests accepted by the fake service.
- **Interface:** empty, loading, error, paused and refused states; `auditUi` returns `[]` at 390 and 1280 px in both themes.
- Automated tests use fake services. The first real sends happen only with the maintainer present.

## Risks

| Risk | Level | Answer |
|---|---|---|
| YouTube or Meta treats automatic comments as spam. Their purpose here, bringing impressions, is close to what the spam rules describe | **Medium to high** | Low caps, useful comments, no links, stop at the first refusal. The risk cannot be removed, and the channel itself is at stake |
| Zernio's shared YouTube project is restricted because of automatic comments | Medium | Ask Zernio before step 3 |
| A false or tactless answer goes out with nobody reading it | Medium | Filter, documents only, Needs you list, log, delete; the approval switch stays available |
| "All platforms" is not reachable | Certain | The table above says where and why |
| Nine trials a day refused, or poorly distributed | Medium | Start at 3, raise after two weeks of results |
| Platforms change their rules again | Medium | Each network can be turned off alone |

## Not verified

- Whether Zernio can comment on a stranger's post on Threads and Facebook. Needs one real comment each.
- Whether a trial reel's figures arrive in Zernio like those of other reels. Needs one real trial.
- Whether YouTube and Zernio accept a standing consent for automatic comments.
- X's help page on automation blocks automated reading, so X's rules here come from its Developer Guidelines.

## Decisions for the maintainer

1. Accept that automatic comments on strangers' posts exist only on YouTube, and Threads if its test passes?
2. Accept the risk for the YouTube channel, starting at 5 comments a day? Recommended: yes at 5, raised only after a month without a refusal.
3. Trial reels: start at 3 a day and raise to 9 after two weeks? Recommended: yes.
4. Turn X on, with its cost per call? Recommended: not in version 1.
5. Allow real tests, with the maintainer present: one trial reel, and one comment each on YouTube, Threads and Facebook?
6. In which country was the TikTok account created? Messages are impossible for the EEA, Switzerland and the UK.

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
25. Meta, [Instagram mentions](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/mentions/); Zernio, [Reply to a mention](https://docs.zernio.com/v2/mentions/create-mention-reply), which refuses Facebook and LinkedIn
26. Meta, [Threads limits](https://developers.facebook.com/docs/threads/overview/)
27. Meta, [Messaging policy](https://developers.facebook.com/docs/messenger-platform/policy/policy-overview/)
28. Regulation (EU) 2024/1689, Article 50(1), as described by [Usercentrics](https://usercentrics.com/knowledge-hub/eu-ai-act-high-risk-delay-article-50-transparency-consent/) (S); the official text was not read
