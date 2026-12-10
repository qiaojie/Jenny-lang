// 用法：node fn_len.mjs <backend/lower 目录>（在仓库根执行，借用 compiler/node_modules/typescript）
import { createRequire } from "node:module";
const ts = createRequire(process.cwd() + "/compiler/package.json")("typescript");
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) {
  const text = readFileSync(join(dir, f), "utf8");
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
  const rows = [];
  const visit = (n, owner) => {
    if (ts.isFunctionLike(n) && n.body) {
      const a = sf.getLineAndCharacterOfPosition(n.getStart()).line, b = sf.getLineAndCharacterOfPosition(n.end).line;
      const nm = n.name?.getText?.() ?? (ts.isVariableDeclaration(n.parent) ? n.parent.name.getText() : "<anon>");
      rows.push([b - a + 1, nm, a + 1]);
    }
    ts.forEachChild(n, (c) => visit(c));
  };
  visit(sf);
  rows.sort((x, y) => y[0] - x[0]);
  console.log(f.padEnd(22), "lines", text.split("\n").length, "max:", rows.slice(0, 3).map((r) => `${r[1]}@${r[2]}=${r[0]}`).join(", "), "over500:", rows.filter((r) => r[0] > 500).length);
}
