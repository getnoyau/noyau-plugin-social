// What to tell an agent of the project so that it collects the figures itself. lib/agents.js reads the file it writes; README, "Figures from your agents", says the same.
export const FILE = ".noyau/plugins/noyau-social.json";

// `accounts`: those of the project, as { network, handle }. `today`: "2026-01-31".
export function instructionsFor(accounts, today) {
  const example = {
    version: 1, source: "Name of your collector",
    accounts: accounts.map(({ network, handle }) => ({ network, handle, days: { [today]: { followers: 1300, views: 1000, reach: 800, likes: 60, comments: 10, shares: 5, saves: 5 } } })),
    posts: accounts.slice(0, 1).map(({ network, handle }) => ({ network, handle, url: "https://example.com/post", at: `${today}T00:00:00Z`, media: "video", text: "The caption of the post", views: 4000, reach: 3100, likes: 280, comments: 12, shares: 8, saves: 4 })),
    planned: accounts.slice(0, 1).map(({ network, handle }) => ({ network, handle, at: `${today}T23:00:00+02:00`, title: "What the post will say", media: "image", automation: "Name of the automation", url: "https://example.com/item" })),
  };
  return `Once a day, collect the figures of this project's social accounts and write them to ${FILE}, in the project's folder. The Social page of Noyau reads this file.

Accounts:
${accounts.map(({ network, handle }) => `- ${network}: ${handle}`).join("\n")}

Use the access this project already has. Never sign in, buy anything or work around a protection to get a figure: leave it out and say so.

Format, with made-up figures:

${JSON.stringify(example, null, 2)}

Rules:
- "days" uses UTC dates. "followers" is the count on that day. "views", "reach", "likes", "comments", "shares" and "saves" are what the account gained that day, never running totals.
- "posts" is optional: the latest known totals of each post of the last 90 days. "media" is "video", "carousel", "image" or "text". "at" is the time it was published.
- "planned" is optional: the posts that automations of this project will publish in the next 30 days, shown read only in the calendar, 500 at most. "at" holds its offset from UTC. "media", "automation" and "url" are optional. Write the whole list again each time, without the posts that will not go out any more.
- Whole numbers only. Leave out what you do not know, never write 0 instead.
- Keep the days already in the file and add the new one, 400 days at most. Keep the file under 2 MB.
- Write a temporary file first, then rename it into place.
- Never put a key, a token or a password in this file.
`;
}
