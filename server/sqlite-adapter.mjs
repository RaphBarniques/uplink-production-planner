import { DatabaseSync } from "node:sqlite";
import {readFileSync} from "node:fs";
export function openProjectDb(filename) {
  const sqlite=new DatabaseSync(filename);
  sqlite.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
  // Apply the same schema migration locally, once.
  sqlite.exec("CREATE TABLE IF NOT EXISTS uplink_migrations (name TEXT PRIMARY KEY)");
  for(const migration of ["0000_shared_projects","0001_stockroom","0002_project_kinds","0003_device_library","0004_crew_links","0005_crew_sharing","0006_project_delete"]){
    if(sqlite.prepare("SELECT name FROM uplink_migrations WHERE name=?").get(migration))continue;
    sqlite.exec("BEGIN IMMEDIATE");
    try{
      if(!sqlite.prepare("SELECT name FROM uplink_migrations WHERE name=?").get(migration)){
        sqlite.exec(readFileSync(new URL("../drizzle/"+migration+".sql",import.meta.url),"utf8"));
        sqlite.prepare("INSERT INTO uplink_migrations VALUES (?)").run(migration);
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
