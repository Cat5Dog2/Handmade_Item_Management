import { vi } from "vitest";
import { loadTargetEnv } from "./target-env";

const envFiles = vi.hoisted(() => new Map<string, string>());

// ローカルの .env* を読まず、テストで用意した内容だけを読み込ませる
vi.mock("node:fs", async () => {
  const actual = await vi.importActual<typeof import("node:fs")>("node:fs");
  const getFileName = (filePath: string) => {
    const normalizedPath = filePath.replaceAll("\\", "/");

    return normalizedPath.endsWith("/apps/api/.env")
      ? "apps/api/.env"
      : (normalizedPath.split("/").at(-1) ?? "");
  };

  return {
    ...actual,
    existsSync: (filePath: string) => envFiles.has(getFileName(filePath)),
    readFileSync: (filePath: string) =>
      Buffer.from(envFiles.get(getFileName(filePath)) ?? "")
  };
});

const originalEnv = process.env;

const PROD_ENV_FILE = [
  "FIREBASE_PROJECT_ID=prod-project",
  "GOOGLE_CLOUD_PROJECT=prod-project",
  "APP_OWNER_EMAIL=owner@example.com",
  "DEMO_OWNER_PASSWORD=prod-file-password",
  "DEMO_SEED_COUNT=10"
].join("\n");

describe("loadTargetEnv", () => {
  beforeEach(() => {
    envFiles.clear();
    envFiles.set(".env", PROD_ENV_FILE);
    process.env = {};
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it.each(["stg", "demo"] as const)(
    "does not let .env or the parent process choose the %s project and owner",
    (target) => {
      process.env = {
        APP_OWNER_EMAIL: "parent@example.com",
        FIREBASE_PROJECT_ID: "parent-project",
        GOOGLE_CLOUD_PROJECT: "parent-project"
      };
      envFiles.set(
        `.env.${target}`,
        "FIREBASE_PROJECT_ID=\nGOOGLE_CLOUD_PROJECT=prod-project"
      );

      loadTargetEnv(target);

      expect(process.env.FIREBASE_PROJECT_ID).toBeUndefined();
      expect(process.env.GOOGLE_CLOUD_PROJECT).toBeUndefined();
      expect(process.env.APP_OWNER_EMAIL).toBeUndefined();
      expect(process.env.DEMO_SEED_COUNT).toBe("10");
    }
  );

  it("uses the project of .env.demo for both project variables", () => {
    envFiles.set(
      ".env.demo",
      [
        "FIREBASE_PROJECT_ID=demo-project",
        "GOOGLE_CLOUD_PROJECT=prod-project",
        "APP_OWNER_EMAIL=viewer@example.com",
        "DEMO_OWNER_PASSWORD=viewer-password"
      ].join("\n")
    );

    loadTargetEnv("demo");

    expect(process.env).toMatchObject({
      APP_OWNER_EMAIL: "viewer@example.com",
      DEMO_OWNER_PASSWORD: "viewer-password",
      FIREBASE_PROJECT_ID: "demo-project",
      GOOGLE_CLOUD_PROJECT: "demo-project"
    });
  });

  it.each(["", "DEMO_OWNER_PASSWORD="])(
    "does not reuse another password when .env.demo has %j",
    (demoEnvFile) => {
      process.env = { DEMO_OWNER_PASSWORD: "parent-password" };
      envFiles.set(".env.demo", demoEnvFile);

      loadTargetEnv("demo");

      expect(process.env.DEMO_OWNER_PASSWORD).toBeUndefined();
    }
  );

  it("keeps the stg password passed by the deploy script even if .env has one", () => {
    envFiles.set(".env.stg", "APP_PASS=stg-password");
    process.env = { DEMO_OWNER_PASSWORD: "stg-password" };

    loadTargetEnv("stg");

    expect(process.env.DEMO_OWNER_PASSWORD).toBe("stg-password");
  });

  it("does not use the password in .env for stg when none is given", () => {
    envFiles.set(".env.stg", "APP_PASS=stg-password");

    loadTargetEnv("stg");

    expect(process.env.DEMO_OWNER_PASSWORD).toBeUndefined();
  });

  it("prefers the password in .env.stg over the one passed by the caller", () => {
    envFiles.set(".env.stg", "DEMO_OWNER_PASSWORD=stg-file-password");
    process.env = { DEMO_OWNER_PASSWORD: "caller-password" };

    loadTargetEnv("stg");

    expect(process.env.DEMO_OWNER_PASSWORD).toBe("stg-file-password");
  });

  it("uses .env as the source for prod and lets .env.prod override it", () => {
    loadTargetEnv("prod");
    expect(process.env.FIREBASE_PROJECT_ID).toBe("prod-project");

    envFiles.set(".env.prod", "FIREBASE_PROJECT_ID=separate-prod-project");
    loadTargetEnv("prod");
    expect(process.env.FIREBASE_PROJECT_ID).toBe("separate-prod-project");
  });

  it("applies the caller, apps/api/.env and .env in that order for the emulator seed", () => {
    process.env = { FIREBASE_PROJECT_ID: "emulator-project" };
    envFiles.set(
      "apps/api/.env",
      "FIREBASE_PROJECT_ID=api-project\nAPP_OWNER_EMAIL=api@example.com"
    );

    loadTargetEnv("emulator", { overwriteWithBaseEnv: false });

    expect(process.env).toMatchObject({
      APP_OWNER_EMAIL: "api@example.com",
      DEMO_SEED_COUNT: "10",
      FIREBASE_PROJECT_ID: "emulator-project"
    });
  });
});
