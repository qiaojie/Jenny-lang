import { inferEffects } from "../../../../compiler/src/verify/effect_inferencer.ts";
import { lex } from "../../../../compiler/src/frontend/lexer.ts";
import { parseTokens } from "../../../../compiler/src/frontend/rd_parser.ts";
import { stampModuleIdentity, pkgModKeyOf } from "../../../../compiler/src/core/ast.ts";
import { coreOf } from "../../../../compiler/src/core/lower.ts";

function parseMem(code, filePath, pkgId) {
  const lx = lex(code, filePath);
  const pr = parseTokens(lx.tokens, filePath);
  const modPath = pr.file.module?.path.join(".") ?? "";
  const pkgModKey = pkgModKeyOf(pkgId, modPath);
  stampModuleIdentity(coreOf(pr.file), pkgId, pkgModKey);
  return {
    path: filePath,
    module: modPath,
    file: pr.file,
    isBlueprint: false,
    pkgDir: pkgId === "std" ? "F:/fake_std" : "F:/fake_app",
    pkgId,
    pkgModKey,
    vis: "pub",
  };
}

// Simulate `std.collections` having `mk_lru` which does `new handle` (`AllocHandle`),
// and `std.time` having `now_io` which calls an internal `IO` helper (not in STD_TAGS!),
// while `app` (`allow_effects = []`) imports `std.collections` and `std.time`!
const stdCol = parseMem(
  `module std.collections\npub struct Node { pub x: i64 }\npub fn mk_lru() -> handle(own) Node {\n  return new handle Node { x: 1 }\n}\n`,
  "F:/fake_std/collections/mod.jn",
  "std",
);

const stdIo = parseMem(
  `module std.io\npub fn println(s: str) {}\n`,
  "F:/fake_std/io/mod.jn",
  "std",
);

const stdTime = parseMem(
  `module std.time\nimport std.io\npub fn now_with_io() -> i64 {\n  io.println("clock")\n  return 1\n}\n`,
  "F:/fake_std/time/mod.jn",
  "std",
);

const appMain = parseMem(
  `module app.main\nimport std.collections\nimport std.collections.{mk_lru}\nimport std.time\npub fn caller_mod() -> handle(own) collections.Node {\n  val _t: i64 = time.now_with_io()\n  return collections.mk_lru()\n}\npub fn caller_mem() -> handle(own) collections.Node {\n  return mk_lru()\n}\n`,
  "F:/fake_app/main.jn",
  "path:F:/fake_app",
);

// Build edges matching package.ts scanEdges (`stdTag: isStd ? imp.path[1] : null`)!
function edgesFor(m, byMod) {
  const out = [];
  for (const it of m.file.items) {
    if (it.kind !== "ImportDecl") continue;
    const isStd = it.path[0] === "std";
    out.push({
      decl: it,
      target: byMod.get(it.path.join(".")) ?? null,
      stdTag: isStd ? (it.path[1] ?? null) : null,
    });
  }
  return out;
}

const mods = [appMain, stdCol, stdTime, stdIo];
const byMod = new Map(mods.map((m) => [m.module, m]));
const byKey = new Map(mods.map((m) => [m.pkgModKey, m]));
const edges = new Map(mods.map((m) => [m, edgesFor(m, byMod)]));

const pkg = {
  rootDir: "F:/fake_app",
  entry: appMain,
  modules: mods,
  catalogs: new Map(),
  moduleByKey: byKey,
  edges,
  cAliases: new Set(),
  grants: new Map([
    ["F:/fake_app", new Set()],
    ["F:/fake_std", new Set(["IO", "FileSystem", "Net", "Env", "Process"])],
  ]),
  depGrants: new Map(),
  rootPkgName: "app",
  manifestDiags: [],
  pkgNames: new Map([
    ["F:/fake_app", "app"],
    ["F:/fake_std", "std"],
  ]),
};

const rep = inferEffects(pkg);
console.log("=== Diagnostics from inferEffects ===");
console.log(rep.diags);
console.log("=== Inferred effect & domain sets per function ===");
for (const [fnDecl, effSet] of rep.sets) {
  console.log(`${fnDecl.name}: [${[...effSet].join(", ")}]`);
}
