import { GET, defineChannel } from "#public/channels/index.js";

export default defineChannel({
  fetchFile: async (url) => (url.startsWith("https://files.example.com/") ? Buffer.from("ok") : null),
  routes: [GET("/health", async () => new Response("ok"))],
});
