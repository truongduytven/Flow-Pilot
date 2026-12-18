import { command } from "./lib";
import { claims } from "../../contracts/templates";
await command("seed", async (db) => {
  await db.query("begin");
  try {
    const id = "00000000-0000-4000-8000-000000000001";
    await db.query(
      "insert into workspaces(id,name) values($1,'Thư viện mẫu') on conflict do nothing",
      [id],
    );
    await db.query(
      "insert into projects(id,workspace_id,name,slug) values($1,$1,'Mẫu','demo') on conflict do nothing",
      [id],
    );
    await db.query(
      "insert into workflows(project_id,name,slug,draft_graph) values($1,$2,'claims',$3) on conflict do nothing",
      [id, claims.name, claims],
    );
    await db.query("commit");
    return "Đã nạp mẫu riêng cho phát triển";
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
});
