// The figures a page can be read by. Views are called impressions on some networks.
export const METRICS = [
  ["followers", "Followers"], ["views", "Views"], ["reach", "Reach"], ["likes", "Likes"],
  ["comments", "Comments"], ["shares", "Shares"], ["saves", "Saves"], ["engagement", "Engagement"],
];
export const FLOWS = ["views", "reach", "likes", "comments", "shares", "saves"];
const IMPRESSIONS = ["x", "linkedin"];

export const metricLabel = (name, networks = []) => (name === "views" && networks.some((network) => IMPRESSIONS.includes(network)) ? "Views (impressions)" : METRICS.find(([id]) => id === name)?.[1] || name);
