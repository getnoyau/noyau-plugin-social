// Server side of the plugin. ctx.storage is private to this plugin and to the signed-in account.
import { blocks, definePlugin, storedCollection } from "@getnoyau/plugin-sdk";

const count = async (ctx) => (await ctx.storage.get("count")) || 0;

async function greet({ name }, ctx) {
  const total = (await count(ctx)) + 1;
  await ctx.storage.set("count", total);
  return { message: `${ctx.settings.greeting || "Hello"} ${String(name || "").slice(0, 60)}!`, total };
}

const summary = async (ctx) => [
  blocks.stat("Greetings", String(await count(ctx)), "for your account"),
  blocks.button("Reset", "reset"),
];

export default definePlugin({
  // MCP tools: agents can call them once the plugin is enabled.
  tools: { greet },
  // HTTP routes under /api/plugins/hello-world/routes/...
  routes: {
    "GET /count": async (_request, ctx) => ({ count: await count(ctx) }),
  },
  // Actions: called by buttons and forms in views, or by the framed page.
  actions: {
    greet: (payload, ctx) => greet(payload, ctx),
    reset: async (_payload, ctx) => { await ctx.storage.set("count", 0); return { count: 0 }; },
  },
  views: {
    home: async (_payload, ctx) => blocks.view("Hello",
      blocks.text("Each account has its own counter; the plugin only sees its own data."),
      await summary(ctx),
      blocks.divider(),
      blocks.form("greet", [{ key: "name", label: "Who should we greet?", type: "text", placeholder: "Sam" }], "Greet"),
    ),
  },
  widgets: {
    counter: async (_payload, ctx) => blocks.view("Greetings", await summary(ctx)),
  },
  // Offline collection: readable and editable without network, synced when the device is back online.
  offline: {
    notes: storedCollection("notes", { validate: ({ text }) => { if (!String(text || "").trim()) throw new Error("Empty note."); return { text: String(text).slice(0, 280) }; } }),
  },
});
