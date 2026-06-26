import { defineWorkersProject } from "@cloudflare/vitest-pool-workers/config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          environment: "node",
          include: ["test/schema.spec.ts", "test/auth.spec.ts"],
          globals: true,
        },
      },
      defineWorkersProject({
        test: {
          name: "integration",
          include: ["test/queries.spec.ts", "test/routes.spec.ts"],
          globals: true,
          poolOptions: {
            workers: {
              wrangler: { configPath: "./wrangler.toml" },
              miniflare: {
                d1Databases: ["DB"],
                bindings: { API_KEY: "test-secret" },
              },
            },
          },
        },
      }),
    ],
  },
});
