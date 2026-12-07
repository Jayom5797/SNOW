// Development entry point. In development the API always uses its own port, so a
// PORT set for the frontend dev server (for example by `aws amplifygen3 local run`)
// does not move it. Deployed builds start src/server.js, which reads PORT.
process.env.PORT = process.env.API_PORT || "5000";

await import("./server.js");
