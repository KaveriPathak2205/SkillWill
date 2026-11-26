import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { eq } from "drizzle-orm";
import fs from "node:fs";

function openShim(file) {
  const db = new DatabaseSync(file);
  return {
    exec(sql) {
      db.exec(sql);
    },
    prepare(sql) {
      const stmt = db.prepare(sql);
      const raw = {
        get(...params) {
          const row = stmt.get(...params);
          if (!row) return undefined;
          return stmt.columns().map((column) => row[column.name]);
        },
        all(...params) {
          const cols = stmt.columns();
          return stmt.all(...params).map((row) => cols.map((column) => row[column.name]));
        },
      };
      return {
        run(...params) {
          const info = stmt.run(...params);
          return { changes: Number(info.changes), lastInsertRowid: info.lastInsertRowid };
        },
        all(...params) {
          return stmt.all(...params);
        },
        get(...params) {
          return stmt.get(...params);
        },
        raw() {
          return raw;
        },
      };
    },
    transaction(fn) {
      const wrapped = (arg) => {
        db.exec("BEGIN");
        try {
          const result = fn(arg);
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      };
      wrapped.deferred = wrapped;
      wrapped.immediate = wrapped;
      wrapped.exclusive = wrapped;
      return wrapped;
    },
  };
}

fs.mkdirSync("data", { recursive: true });
const client = openShim("data/smoke.db");
client.exec("drop table if exists notes");
const notes = sqliteTable("notes", {
  id: text("id").primaryKey(),
  body: text("body").notNull(),
  n: integer("n").notNull(),
});
const db = drizzle(client);
client.exec("create table notes (id text primary key, body text not null, n integer not null)");
const inserted = db.insert(notes).values({ id: "a", body: "hello", n: 2 }).returning().get();
const found = db.select().from(notes).where(eq(notes.id, "a")).get();
console.log(JSON.stringify({ inserted, found }));
