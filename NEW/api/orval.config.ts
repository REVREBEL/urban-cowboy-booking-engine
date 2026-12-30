import { defineConfig } from "orval";

export default defineConfig({
  api: {
    input: { target: "./contracts/openapi.yaml" },
    output: {
      target: "./client/generated/client.ts",
      client: "fetch",
      mode: "single",
      override: { fetch: { includeHttpResponseReturnType: false } },
    },
  },
});
