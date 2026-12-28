import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

export type EnvTarget = "emulator" | "stg" | "demo" | "prod";

const repoRoot = path.resolve(__dirname, "..", "..", "..");

function readEnvFile(fileName: string): Record<string, string> {
  const envPath = path.join(repoRoot, fileName);

  return existsSync(envPath) ? dotenv.parse(readFileSync(envPath)) : {};
}

function applyEnvValues(
  values: Record<string, string>,
  { overwrite = true } = {}
) {
  for (const [key, value] of Object.entries(values)) {
    if (!overwrite && process.env[key] !== undefined) {
      continue;
    }

    if (value.trim() === "" && process.env[key] !== undefined) {
      continue;
    }

    process.env[key] = value;
  }
}

function setOrClearEnv(key: string, value: string | undefined) {
  if (value?.trim()) {
    process.env[key] = value;
    return;
  }

  delete process.env[key];
}

/**
 * Loads the default env files, then the env file of the target environment.
 * Commands that use this must not import `./env`: it applies `.env` at import
 * time, which makes its values look like they were given by the caller.
 *
 * For stg and demo, the values that select the project and its accounts are
 * never taken from `.env` (prod). They come from `.env.<target>`, and only the
 * stg password may also be passed by the caller, which the deploy script does.
 */
export function loadTargetEnv(
  target: EnvTarget,
  { overwriteWithBaseEnv = true } = {}
) {
  const callerOwnerPassword = process.env.DEMO_OWNER_PASSWORD;

  applyEnvValues(readEnvFile("apps/api/.env"), { overwrite: false });
  applyEnvValues(readEnvFile(".env"), { overwrite: overwriteWithBaseEnv });

  if (target === "emulator") {
    return;
  }

  const targetValues = readEnvFile(`.env.${target}`);
  applyEnvValues(targetValues);

  if (target === "prod") {
    return;
  }

  setOrClearEnv("FIREBASE_PROJECT_ID", targetValues.FIREBASE_PROJECT_ID);
  setOrClearEnv("GOOGLE_CLOUD_PROJECT", targetValues.FIREBASE_PROJECT_ID);
  setOrClearEnv("APP_OWNER_EMAIL", targetValues.APP_OWNER_EMAIL);
  setOrClearEnv(
    "DEMO_OWNER_PASSWORD",
    targetValues.DEMO_OWNER_PASSWORD?.trim() ||
      (target === "stg" ? callerOwnerPassword : undefined)
  );
}
