// What is surely the project's own among the profiles found. Also used by the page.
// Whether a file speaks for the project: its README, its docs or a page of its site. Code, data and samples also hold invented profiles.
const README = /^readme(?:\.[a-z-]+)*$/i;
const TEXT = /\.(?:md|mdx|txt|rst|html?|xhtml|astro)$/i;
const PAGE = /\.(?:html?|xhtml|astro|mdx|vue|svelte|php|erb|ejs|hbs|liquid|njk|twig|jsx|tsx)$/i;
const DOC_DIRS = new Set(["docs", "doc", "documentation"]);
const SITE_DIRS = new Set(["site", "website", "www", "public", "pages", "landing"]);
const SAMPLE = /(?:^|[._-])(?:tests?|specs?|e2e|mocks?|fixtures?|samples?|examples?|demos?|stories|templates?)(?:$|[._-])/i;

export function isOwnPage(file) {
  const parts = String(file || "").split(/[\\/]/).filter(Boolean);
  if (!parts.length || parts.some((part) => SAMPLE.test(part))) return false;
  const name = parts.at(-1);
  const dirs = parts.slice(0, -1).map((dir) => dir.toLowerCase());
  if (!dirs.length) return README.test(name) || /\.(?:html?|xhtml|astro)$/i.test(name);
  return (DOC_DIRS.has(dirs[0]) && TEXT.test(name)) || (dirs.some((dir) => SITE_DIRS.has(dir)) && PAGE.test(name));
}

// The project's own account of a network, from the surest source: the one it comments with, the one its playbook made, its agents' file, a page of its own.
// One that only a service knows may belong to another project, and one that only its code holds may be invented.
export const ownAccount = (network, proposals) => {
  const own = proposals.filter((item) => item.network === network);
  return own.find(({ comments }) => comments) || own.find(({ playbook }) => playbook) || own.find(({ agents }) => agents) || own.find(({ sure }) => sure) || null;
};
