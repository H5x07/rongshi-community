import Database from "better-sqlite3";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const fixture = join(tmpdir(), `rongshi-migration-${process.pid}.db`);
const db = new Database(fixture);
db.exec(`
  CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, detail TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, owner_id INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE project_stages (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, order_index INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE project_modules (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, stage_id INTEGER NOT NULL, module_type TEXT NOT NULL, display_name TEXT NOT NULL, order_index INTEGER NOT NULL, status TEXT NOT NULL, config TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
`);
const now = Date.now();
db.prepare("INSERT INTO projects (id,name,detail,source,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(1, "active", "detail", "member", "active", now, now);
db.prepare("INSERT INTO projects (id,name,detail,source,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(2, "completed", "detail", "member", "completed", now, now);
db.prepare("INSERT INTO projects (id,name,detail,source,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(3, "empty", "detail", "member", "active", now, now);
const stage = db.prepare("INSERT INTO project_stages (id,project_id,name,description,order_index,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)");
stage.run(1, 1, "one", "", 0, "current", now, now); stage.run(2, 1, "two", "", 1, "upcoming", now, now); stage.run(3, 2, "done", "", 0, "current", now, now); stage.run(4, 3, "empty", "", 0, "current", now, now);
const moduleInsert = db.prepare("INSERT INTO project_modules (id,project_id,stage_id,module_type,display_name,order_index,status,config,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
moduleInsert.run(1, 1, 1, "task", "first", 0, "active", '{"keep":true}', now, now);
moduleInsert.run(2, 1, 2, "task", "second", 0, "active", '{"second":true}', now, now);
moduleInsert.run(3, 2, 3, "task", "done", 0, "active", '{"keep":"done"}', now, now);
moduleInsert.run(4, 2, 3, "task", "archived", 1, "archived", '{"keep":"archive"}', now, now);

function applyMigration(path: string) { for (const statement of readFileSync(path, "utf8").split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean)) db.exec(statement); }
try {
  applyMigration(join(process.cwd(), "drizzle", "0003_bent_omega_flight.sql"));
  applyMigration(join(process.cwd(), "drizzle", "0004_lazy_photon.sql"));
  const first = db.prepare("SELECT runtime_status,config FROM project_modules WHERE id=1").get() as { runtime_status: string; config: string };
  const second = db.prepare("SELECT runtime_status FROM project_modules WHERE id=2").get() as { runtime_status: string };
  const done = db.prepare("SELECT runtime_status FROM project_modules WHERE id=3").get() as { runtime_status: string };
  const archived = db.prepare("SELECT runtime_status FROM project_modules WHERE id=4").get() as { runtime_status: string };
  const emptyProject = db.prepare("SELECT status FROM projects WHERE id=3").get() as { status: string };
  const emptyStage = db.prepare("SELECT status FROM project_stages WHERE id=4").get() as { status: string };
  const index = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='project_modules_one_active'").get();
  if (first.runtime_status !== "active" || first.config !== '{"keep":true}' || second.runtime_status !== "pending" || done.runtime_status !== "completed" || archived.runtime_status !== "skipped" || emptyProject.status !== "completed" || emptyStage.status !== "completed" || !index) throw new Error("migration preservation assertions failed");
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY); INSERT INTO users VALUES (1), (2);
    CREATE TABLE project_members (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','member')), status TEXT NOT NULL, joined_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO project_members VALUES (1,1,1,'owner','active',1,1,1),(2,1,2,'member','active',1,1,1);`);
  const beforeMembers = JSON.stringify(db.prepare("SELECT * FROM project_members ORDER BY id").all());
  applyMigration(join(process.cwd(), "drizzle", "0011_project_admin.sql"));
  if (beforeMembers !== JSON.stringify(db.prepare("SELECT * FROM project_members ORDER BY id").all())) throw new Error("project_admin migration changed existing memberships");
  db.prepare("UPDATE project_members SET role='project_admin' WHERE id=2").run();
  db.prepare("UPDATE project_stages SET status='archived' WHERE id=2").run();
  if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("migration left broken foreign keys");
  console.log("migration verification passed: config/order/lifecycle/archive/empty-project/index, project_admin upgrade preserves memberships, archived stage TEXT compatibility, foreign key integrity");
} finally {
  db.close();
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixture}${suffix}`)) rmSync(`${fixture}${suffix}`);
}
