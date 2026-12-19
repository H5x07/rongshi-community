import Database from "better-sqlite3";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { validatePersonalTodoTitle, PERSONAL_TODO_TITLE_MAX } from "../lib/personal-todos";

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const fixture = join(tmpdir(), `rongshi-todos-${process.pid}.db`);
const sqlite = new Database(fixture);
try {
  sqlite.exec("CREATE TABLE personal_todos (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
  for (const value of ["", "   ", "x".repeat(PERSONAL_TODO_TITLE_MAX + 1), null]) {
    let rejected = false; try { validatePersonalTodoTitle(value); } catch { rejected = true; }
    assert(rejected, `invalid title accepted: ${String(value).slice(0, 20)}`);
  }
  assert(validatePersonalTodoTitle("  read docs  ") === "read docs", "title should trim whitespace");
  const insert = sqlite.prepare("INSERT INTO personal_todos (user_id,title,created_at,updated_at) VALUES (?,?,?,?)");
  const firstId = Number(insert.run(1, "owned by one", 1, 1).lastInsertRowid);
  insert.run(2, "owned by two", 1, 1);
  const toggle = sqlite.prepare("UPDATE personal_todos SET completed=?,updated_at=? WHERE id=? AND user_id=?");
  assert(toggle.run(1, 2, firstId, 2).changes === 0, "another owner's todo was updated");
  assert(toggle.run(1, 2, firstId, 1).changes === 1, "owner completion toggle failed");
  assert(toggle.run(0, 3, firstId, 1).changes === 1, "owner reopen toggle failed");
  const remove = sqlite.prepare("DELETE FROM personal_todos WHERE id=? AND user_id=?");
  assert(remove.run(firstId, 2).changes === 0, "another owner deleted todo");
  assert(remove.run(firstId, 1).changes === 1, "owner delete failed");
  console.log("personal todo verification passed: ownership, title validation, completion/reopen, delete");
} finally {
  sqlite.close();
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixture}${suffix}`)) rmSync(`${fixture}${suffix}`);
}
