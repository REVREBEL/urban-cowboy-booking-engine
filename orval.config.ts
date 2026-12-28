import { defineConfig } from "orval";

export default defineConfig({
  api: {
    input: { target: "./docs/api/openapi.yaml" },
    output: {
      target: "./src/lib/api/generated/client.ts",
      client: "fetch",
      mode: "single",
      override: { fetch: { includeHttpResponseReturnType: false } },
    },
  },
});
