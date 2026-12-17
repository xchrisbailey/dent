import { Effect } from "effect";
import type { ApiClientShape } from "../../src/ui/ApiClient.ts";

export function makeDefaultSyncApiStub(): Pick<
  ApiClientShape,
  "getSyncStatus" | "enrollTeller" | "runSyncAll" | "syncAccount"
> {
  return {
    getSyncStatus: () =>
      Effect.succeed({
        tellerConfigured: false,
        tellerAppId: null,
        tellerEnv: "sandbox",
        enrollments: [],
        accounts: [],
      }),
    enrollTeller: () => Effect.fail(new Error("Unused")),
    runSyncAll: () =>
      Effect.succeed({
        syncedAccounts: 0,
        failedAccounts: 0,
        results: [],
      }),
    syncAccount: () => Effect.fail(new Error("Unused")),
  };
}
