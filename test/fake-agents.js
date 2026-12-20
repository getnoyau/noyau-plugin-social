// What a project's agents would write for Social, made up: 70 days of two accounts and 24 posts. Used by the unit and browser tests.
const DAY = 86_400_000;

// Instagram gains 10 followers a day (5000 → 5690), Telegram 1 (821 → 890). Videos do three times better.
export function agentsFile(now = Date.now()) {
  const date = (back) => new Date(now - back * DAY).toISOString().slice(0, 10);
  const days = (read) => Object.fromEntries(Array.from({ length: 70 }, (_, index) => [date(69 - index), read(index)]));
  return {
    version: 1, source: "Atlas metrics",
    accounts: [
      { network: "instagram", handle: "atlas.app", days: days((index) => ({ followers: 5000 + index * 10, views: 1000, likes: 50 + (index % 7), comments: 6, shares: 3 })) },
      { network: "telegram", handle: "Atlas_News", days: days((index) => ({ followers: 821 + index })) },
      { network: "x", handle: "somebody_else", days: days(() => ({ followers: 9 })) },
    ],
    posts: Array.from({ length: 24 }, (_, index) => ({
      network: "instagram", handle: "atlas.app", url: `https://www.instagram.com/p/atlas${index}/`, at: new Date(Math.floor(now / DAY) * DAY - (index * 3 + 1) * DAY + 18 * 3_600_000).toISOString(),
      media: ["video", "image", "text"][index % 3], text: `Release note ${index + 1} #atlas`, views: 4000, likes: index % 3 ? 80 : 280, comments: 12, shares: 8,
    })),
  };
}
