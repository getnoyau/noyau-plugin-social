// A small service: it knows the accounts and their followers, and can do nothing else.
const API = "https://api.example.com/v1";

export default {
  id: "example",
  name: "Example",
  site: "https://example.com",
  description: "Followers of your X accounts.",
  networks: ["x"],
  can: ["stats"],
  credential: { label: "API key", hint: "Create one in Example, with read access." },

  connect(ctx, key) {
    const get = async (path) => {
      const response = await ctx.fetch(`${API}${path}`, { headers: { authorization: `Bearer ${key}` } });
      if (response.ok) return response.json();
      const refused = response.status === 401;
      throw Object.assign(new Error(refused ? "Example refused the API key." : "Example did not answer. The next update will try again."), { statusCode: refused ? 422 : 502, code: refused ? "key" : "down" });
    };
    return {
      verify: () => get("/me"),
      accounts: async () => (await get("/accounts")).map(({ id, username, followers }) => ({ id, network: "x", handle: username, name: username, group: null, followers, lost: false })),
      async stats(ids, from, to) {
        const days = await get(`/followers?ids=${ids.join(",")}&from=${from}&to=${to}`);
        return { rows: days.map(({ id, date, followers }) => ({ account: id, date, followers })), limited: false };
      },
    };
  },
};
