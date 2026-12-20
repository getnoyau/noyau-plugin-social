// Topics, language and accounts to follow that the project's brand documents name. What the user edited wins, and what they removed does not come back.
import { tagOf, followFrom } from "./trend-sources.js";

export const TOPICS_MAX = 6;
export const FOLLOWS_MAX = 10;
export const LANGUAGES = { "": "Any language", en: "English", fr: "French", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese" };
const NAMES = { "": ["any", "all", "any language", "all languages", "toutes"], en: ["english", "anglais"], fr: ["french", "francais"], es: ["spanish", "espagnol", "espanol"], de: ["german", "allemand", "deutsch"], it: ["italian", "italien", "italiano"], pt: ["portuguese", "portugais", "portugues"] };

export const topicKey = (topic) => `topic:${tagOf(topic)}`;
export const followKey = ({ name }) => `follow:${name.toLowerCase()}`;

// The code of a language given by its name or its code, or null.
export function languageOf(value) {
  const name = String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  if (!name) return null;
  const code = /^([a-z]{2})(?:[-_][a-z]{2,4})?$/.exec(name)?.[1];
  return code && Object.hasOwn(LANGUAGES, code) ? code : Object.keys(NAMES).find((key) => NAMES[key].includes(name)) ?? null;
}

const quoted = (values) => new Intl.ListFormat("en").format(values.map((value) => `“${value}”`));

// The record once the documents have spoken, and whether there is something new to read.
// `placed`: the topics they gave. `wanted`: the accounts they name, followed once their page could be read.
export function withNiche(saved, said, now = Date.now()) {
  const { topics: before = [], follows: followed = [], placed = [], removed = [], wanted: asked = [] } = saved;
  const notes = [];
  const given = said.topics.map((topic) => [topicKey(topic), topic]).filter(([key], index, all) => key !== "topic:" && all.findIndex(([other]) => other === key) === index);
  const names = given.map(([key]) => key);
  // A topic taken out of the documents leaves, unless they name none any more or the user wrote it.
  const topics = before.filter((topic) => !given.length || names.includes(topicKey(topic)) || !placed.includes(topicKey(topic)));
  const held = new Set([...topics.map(topicKey), ...removed]);
  const news = given.filter(([key]) => !held.has(key));
  const room = Math.max(0, TOPICS_MAX - topics.length);
  const taken = news.slice(0, room);
  if (said.refused.length) notes.push(`${quoted(said.refused)} ${said.refused.length > 1 ? "are" : "is"} left out: a topic is one to three words, at most 40 characters.`);
  if (news.length > room) notes.push(`${quoted(news.slice(room).map(([, topic]) => topic))} ${news.length - room > 1 ? "are" : "is"} left out: ${TOPICS_MAX} topics at most.`);

  const code = languageOf(said.language);
  if (said.language && code === null) notes.push(`“${said.language}” is not one of the languages known here.`);
  // Topics saved before 0.3.5 were typed with their language.
  const languageEdited = saved.languageEdited ?? (before.length > 0 && !saved.written);

  const accounts = new Map();
  for (const value of said.follows) {
    try { const follow = followFrom(value); accounts.set(followKey(follow), follow); }
    catch (failure) { if (!failure.statusCode) throw failure; notes.push(`${value}: ${failure.message}`); }
  }
  const follows = followed.filter((follow) => !accounts.size || !follow.written || accounts.has(followKey(follow)));
  const wanted = [...accounts].filter(([key]) => !removed.includes(key) && !follows.some((follow) => followKey(follow) === key)).map(([, follow]) => follow);

  const next = {
    ...saved, topics: [...topics, ...taken.map(([, topic]) => topic)], placed: [...new Set([...placed.filter((key) => topics.some((topic) => topicKey(topic) === key)), ...taken.map(([key]) => key)])],
    language: languageEdited || code === null ? saved.language ?? "en" : code, languageEdited, follows, wanted,
    written: { found: said.found, files: said.files, language: code, notes, at: now },
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const changed = !same(next.topics, before) || next.language !== (saved.language ?? "en") || !same(follows, followed) || wanted.some((follow) => !asked.some((other) => followKey(other) === followKey(follow)));
  return { next, changed: changed && next.topics.length + follows.length + wanted.length > 0 };
}

// The record after the user saved topics. `seen`: the topics the page showed when the edit began; those the documents added since then are kept.
export function withTopics(saved, { topics, language, seen }) {
  const { topics: before = [], placed = [], removed = [] } = saved;
  const sent = new Set(topics.map(topicKey));
  const known = Array.isArray(seen) ? new Set(seen.map((topic) => topicKey(String(topic)))) : null;
  const unseen = known ? before.filter((topic) => placed.includes(topicKey(topic)) && !known.has(topicKey(topic)) && !sent.has(topicKey(topic))) : [];
  const kept = [...topics, ...unseen].slice(0, TOPICS_MAX);
  const keys = new Set([...kept, ...unseen].map(topicKey));
  return {
    ...saved, topics: kept, language, languageEdited: Boolean(saved.languageEdited) || !saved.written?.language || language !== saved.language,
    placed: placed.filter((key) => kept.some((topic) => topicKey(topic) === key)),
    removed: [...new Set([...removed, ...before.map(topicKey)])].filter((key) => !keys.has(key)),
  };
}
