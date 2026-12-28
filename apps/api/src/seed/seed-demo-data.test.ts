import { vi } from "vitest";

const createUserMock = vi.hoisted(() => vi.fn());
const getFirestoreDbMock = vi.hoisted(() => vi.fn());
const envFiles = vi.hoisted(() => new Map<string, string>());

// 実際の Firebase へ接続させないためのモック。閲覧用アカウントは未作成とする
vi.mock("../firebase/firebase-admin", () => ({
  getFirebaseAuthClient: () => ({
    createUser: createUserMock,
    getUserByEmail: async () => {
      throw Object.assign(new Error("user not found"), {
        code: "auth/user-not-found"
      });
    },
    listUsers: async () => ({ users: [] })
  }),
  getFirestoreDb: getFirestoreDbMock
}));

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

const SKIPPED_MESSAGE = "[demo-seed] DEMO_SEED_ENABLED=false; seed skipped";

const originalArgv = process.argv;
const originalEnv = process.env;
const originalExitCode = process.exitCode;
const stopBeforeWriting = new Error("stop before writing seed data");

async function runSeed({
  parentEnv = {},
  prodEnvFile = [],
  target = "demo",
  targetEnvFile = []
}: {
  parentEnv?: Record<string, string>;
  prodEnvFile?: string[];
  target?: "demo" | "stg";
  targetEnvFile?: string[];
}) {
  envFiles.set(".env", prodEnvFile.join("\n"));
  envFiles.set(
    `.env.${target}`,
    [
      "FIREBASE_PROJECT_ID=target-project",
      "APP_OWNER_EMAIL=viewer@example.com",
      ...targetEnvFile
    ].join("\n")
  );
  process.argv = ["node", "seed-demo-data.ts", `--target=${target}`];
  process.env = {
    DEMO_SEED_DEMO_CONFIRM: "target-project",
    DEMO_SEED_STG_CONFIRM: "target-project",
    ...parentEnv
  };

  vi.resetModules();
  await import("./seed-demo-data.js");
}

describe("seed-demo-data", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    envFiles.clear();
    createUserMock.mockReset();
    getFirestoreDbMock.mockReset();
    getFirestoreDbMock.mockReturnValue({
      batch: () => {
        throw stopBeforeWriting;
      },
      collection: () => ({
        limit: () => ({ get: async () => ({ empty: true }) })
      })
    });
    logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.env = originalEnv;
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  it.each([
    {
      name: "only .env.demo disables it",
      run: { targetEnvFile: ["DEMO_SEED_ENABLED=false"] }
    },
    {
      name: "the parent process disables it and .env.demo enables it",
      run: {
        parentEnv: { DEMO_SEED_ENABLED: "false" },
        targetEnvFile: ["DEMO_SEED_ENABLED=true"]
      }
    },
    {
      name: ".env disables it and .env.demo does not mention it",
      run: { prodEnvFile: ["DEMO_SEED_ENABLED=false"] }
    },
    {
      name: ".env enables it and .env.demo disables it",
      run: {
        prodEnvFile: ["DEMO_SEED_ENABLED=true"],
        targetEnvFile: ["DEMO_SEED_ENABLED=false"]
      }
    }
  ])("skips the seed when $name", async ({ run }) => {
    await runSeed(run);

    await vi.waitFor(() => {
      expect(logSpy).toHaveBeenCalledWith(SKIPPED_MESSAGE);
    });
    expect(getFirestoreDbMock).not.toHaveBeenCalled();
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it("runs the seed when .env.demo enables it even if .env disables it", async () => {
    await runSeed({
      prodEnvFile: ["DEMO_SEED_ENABLED=false"],
      targetEnvFile: [
        "DEMO_SEED_ENABLED=true",
        "DEMO_OWNER_PASSWORD=viewer-password"
      ]
    });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "[demo-seed] Seed failed",
        stopBeforeWriting
      );
    });
    expect(logSpy).not.toHaveBeenCalledWith(SKIPPED_MESSAGE);
  });

  it("creates the viewer account with the password from .env.demo", async () => {
    await runSeed({
      parentEnv: { DEMO_OWNER_PASSWORD: "parent-password" },
      prodEnvFile: ["DEMO_OWNER_PASSWORD=prod-file-password"],
      targetEnvFile: ["DEMO_OWNER_PASSWORD=viewer-password"]
    });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "[demo-seed] Seed failed",
        stopBeforeWriting
      );
    });
    expect(logSpy).not.toHaveBeenCalledWith(SKIPPED_MESSAGE);
    expect(createUserMock).toHaveBeenCalledTimes(1);
    expect(createUserMock).toHaveBeenCalledWith({
      email: "viewer@example.com",
      emailVerified: true,
      password: "viewer-password"
    });
  });

  it.each([
    { name: "missing", targetEnvFile: [] },
    { name: "blank", targetEnvFile: ["DEMO_OWNER_PASSWORD="] }
  ])(
    "does not create the viewer account when its password is $name in .env.demo",
    async ({ targetEnvFile }) => {
      await runSeed({
        parentEnv: { DEMO_OWNER_PASSWORD: "parent-password" },
        prodEnvFile: ["DEMO_OWNER_PASSWORD=prod-file-password"],
        targetEnvFile
      });

      await vi.waitFor(() => {
        expect(errorSpy).toHaveBeenCalledWith(
          "[demo-seed] Seed failed",
          expect.objectContaining({
            message: "DEMO_OWNER_PASSWORD is required to create demo auth user."
          })
        );
      });
      expect(createUserMock).not.toHaveBeenCalled();
    }
  );

  it("creates the stg account with the password passed by the deploy script", async () => {
    await runSeed({
      parentEnv: { DEMO_OWNER_PASSWORD: "stg-app-pass" },
      prodEnvFile: ["DEMO_OWNER_PASSWORD=prod-file-password"],
      target: "stg",
      targetEnvFile: ["APP_PASS=stg-app-pass"]
    });

    await vi.waitFor(() => {
      expect(createUserMock).toHaveBeenCalledTimes(1);
    });
    expect(createUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ password: "stg-app-pass" })
    );
  });

  it("does not create the stg account with the password in .env", async () => {
    await runSeed({
      prodEnvFile: ["DEMO_OWNER_PASSWORD=prod-file-password"],
      target: "stg"
    });

    await vi.waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        "[demo-seed] Seed failed",
        expect.objectContaining({
          message: "DEMO_OWNER_PASSWORD is required to create stg auth user."
        })
      );
    });
    expect(createUserMock).not.toHaveBeenCalled();
  });
});
