// Order of the planned posts in a profile preview. Moving a post exchanges times, so the calendar keeps the same slots.
export const canMove = (post) => !post.external && !post.unsure && ["draft", "scheduled"].includes(post.status);
export const orderOf = (planned) => planned.filter(canMove).map(({ id }) => id);

// `id` takes the place of `target`; the ones between them shift by one.
export function shift(order, id, target) {
  const [from, to] = [order.indexOf(id), order.indexOf(target)];
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.filter((item) => item !== id);
  next.splice(to, 0, id);
  return next;
}

// The posts in the chosen order, each with the time of its new place. Posts that cannot move keep theirs.
export function arrange(planned, order) {
  const posts = new Map(planned.map((post) => [post.id, post]));
  const ids = order && order.length === orderOf(planned).length && order.every((id) => posts.has(id)) ? order : orderOf(planned);
  let place = 0;
  return planned.map((slot) => (canMove(slot) ? { ...posts.get(ids[place++]), at: slot.at } : slot));
}

export const changedTimes = (planned, order) => arrange(planned, order).filter(({ id, at }) => planned.find((post) => post.id === id).at !== at).map(({ id, at, targets }) => ({ id, at, targets }));
