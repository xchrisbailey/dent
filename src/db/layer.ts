import { SqliteClient } from "@effect/sql-sqlite-bun";
import { Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";

export function makeDatabaseLayer(filename: string) {
  const clientLayer = SqliteClient.layer({ filename });
  const initLayer = Layer.effectDiscard(
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA foreign_keys = ON`;
      if (filename !== ":memory:") {
        yield* sql`PRAGMA journal_mode = WAL`;
      }
    }),
  );
  return initLayer.pipe(Layer.provideMerge(clientLayer));
}
