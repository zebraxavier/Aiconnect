import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./backend/migrations",
  schema: "./backend/schema.ts",
  dialect: "sqlite",
});
