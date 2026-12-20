// The storage of one project.
import { fail } from "./errors.js";

const PROJECT = /^project-[a-z0-9]+-[a-f0-9]{6}$/;

export function projectKey(id) {
  if (!PROJECT.test(String(id || ""))) throw fail("Choose a project first.");
  return `project.${id}`;
}
