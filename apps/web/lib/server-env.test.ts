import { describe, expect, it } from "vitest";

import { nodePostgresUrl } from "./server-env";

describe("nodePostgresUrl", () => {
  it("keeps local URLs working", () => {
    expect(nodePostgresUrl("postgresql+asyncpg://elucen:elucen@localhost:5434/elucen")).toBe(
      "postgresql://elucen:elucen@localhost:5434/elucen",
    );
  });

  it("accepts cloud provider URLs as given", () => {
    expect(
      nodePostgresUrl("postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require"),
    ).toBe("postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require");
    expect(nodePostgresUrl("postgres://u:p@db.example.com:6543/postgres")).toBe("postgresql://u:p@db.example.com:6543/postgres");
  });

  it("translates asyncpg-style TLS settings", () => {
    expect(nodePostgresUrl("postgresql+asyncpg://u:p@h/db?ssl=require&prepared_statement_cache_size=0")).toBe(
      "postgresql://u:p@h/db?sslmode=require",
    );
  });
});
