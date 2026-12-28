import { getFirestoreDb } from "../firebase/firebase-admin";
import {
  assertDemoSeedResetTargetSafety,
  resetDemoSeedData,
  resolveDemoSeedResetMode
} from "./demo-data-reset";
import { resolveDemoSeedTarget } from "./seed-target";
import { loadTargetEnv } from "../target-env";

async function runDemoSeedReset() {
  const target = resolveDemoSeedTarget();
  loadTargetEnv(target, { overwriteWithBaseEnv: target !== "emulator" });

  const mode = resolveDemoSeedResetMode();
  const runtime = assertDemoSeedResetTargetSafety(target, mode);
  const db = getFirestoreDb();
  const result = await resetDemoSeedData(db, {
    mode
  });

  console.log(
    [
      "[demo-seed-reset]",
      `target=${target}`,
      `mode=${mode}`,
      runtime.projectId ? `project=${runtime.projectId}` : undefined
    ]
      .filter(Boolean)
      .join(" ")
  );
  console.log(
    [
      "[demo-seed-reset] finished",
      `resetCount=${result.resetCount}`,
      `matched=${result.matched}`,
      `deleted=${result.deleted}`,
      `skippedMissing=${result.skippedMissing}`,
      `skippedUnsafe=${result.skippedUnsafe}`
    ].join(" ")
  );

  if (mode === "dry-run") {
    console.log(
      "[demo-seed-reset] dry-run only. Re-run with --execute and confirmation env to delete seed documents."
    );
  }
}

runDemoSeedReset().catch((error: unknown) => {
  console.error("[demo-seed-reset] failed", error);
  process.exitCode = 1;
});
