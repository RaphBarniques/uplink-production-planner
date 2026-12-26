import { DatabaseSync } from "node:sqlite";
import {readFileSync} from "node:fs";
export function openProjectDb(filename) {
  const sqlite=new DatabaseSync(filename);
  sqlite.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
  // Apply the same schema migration locally, once.
  sqlite.exec("CREATE TABLE IF NOT EXISTS uplink_migrations (name TEXT PRIMARY KEY)");
  if(!sqlite.prepare("SELECT name FROM uplink_migrations WHERE name=?").get("0000_shared_projects")){
    sqlite.exec("BEGIN IMMEDIATE");
    try{
      if(!sqlite.prepare("SELECT name FROM uplink_migrations WHERE name=?").get("0000_shared_projects")){
        sqlite.exec(readFileSync(new URL("../drizzle/0000_shared_projects.sql",import.meta.url),"utf8"));
        sqlite.prepare("INSERT INTO uplink_migrations VALUES (?)").run("0000_shared_projects");
      }
      sqlite.exec("COMMIT");
    }catch(e){sqlite.exec("ROLLBACK");throw e;}
  }
  return {
    prepare(sql){return {bind(...values){const stmt=sqlite.prepare(sql);return {
      all:async()=>({results:stmt.all(...values)}),
      first:async()=>stmt.get(...values)??null,
      run:async()=>({meta:{changes:Number(stmt.run(...values).changes)}}),
    };}};},
    close(){sqlite.close();},
  };
}
