import { defineChannel, POST } from "#public/channels/index.js";

export default defineChannel({
  routes: [POST("/compatibility/channel", async () => new Response("ok"))],
});
