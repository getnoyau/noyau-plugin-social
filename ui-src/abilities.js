// What a service can do, as the Connections page says it. Every ability of lib/providers needs its words here.
export const ABILITIES = { stats: "Figures", publish: "Scheduled posts", media: "Files from your device", posts: "Recent posts", insights: "Results of each post", trends: "Trends" };
// A service that only publishes says so where a figure could be expected.
export const readsFigures = ({ can }) => can.some((ability) => ["stats", "insights", "posts"].includes(ability));
