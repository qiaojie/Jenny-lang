# 结构设计卡：`verify/decl_check.ts` 按职责拆分与闭包状态显式化

- **任务 ID：** [`T-20261118-decl-check-split-design`](../../handoff/T-20261118-decl-check-split-design.md)（设计）；编码任务 [`T-20261119-decl-check-split-impl`](../../handoff/T-20261119-decl-check-split-impl.md)
- **起草 / 评审：** `antigravity` 起草 v1；`claude-acceptance` 第 1 轮评审（附录 A）；编码第 0 步由 `claude-code` 按附录 A 补写、换基准重测（本卡正文标“（附录 A `M1`）”等出处，附录 A 原文不改，对账见[附录 B](#附录-b第-0-步补写对账与换基准记录)）
- **分支与基准提交：** 分支 `fix-1118`（用户 2026-11-19 定：`decl-split` 已过时，拆分在 `fix-1118` 上做，不改写已有提交）。**v1 的 `文件:行号` 取自 `e97a8c34`；本卡正文现已全部换到新基准 `0caf49ce`**（`fix-1118` 在 `e97a8c34` 之后合入主线三单 `D159` / `D160`、P-27、P-28，`decl_check.ts` 10,154 → 10,281 行，`git diff --numstat e97a8c34 0caf49ce -- compiler/src/verify/decl_check.ts` 为 +136 / −9）。除非特别注明，以下 `文件:行号`、计数、输出一律取自 `0caf49ce`；附录 A 里的行号仍是 `e97a8c34` 的，不改
- **合规依据：** [实施 SOP](../../rules/implementation_sop.md) §4.1 第 4、7 条（补丁指标与真结构方案判据）、§4.2（结构设计卡四项必含内容）、§5 G4、§6 第 8 条；[编译器架构图纸](../../rules/compiler_architecture_guide.md) §1、§2、§5；[`lessons.md`](../../rules/lessons.md) 第 13 条；[`git_commit.md`](../../rules/git_commit.md) §2
- **状态：** **v1 + 附录 A 补写；编码第 1～5 段已完成，自检通过，待独立验收**（任务日志 [`T-20261119-decl-check-split-impl`](../../log/tasks/T-20261119-decl-check-split-impl.md)）
- **用户裁定：** §8.2 的 `R1`～`R4` **用户 2026-11-19 取 A**（`R1`：`call_sig.ts` 与 `synth.ts` 拆开、`check` 与 `stmtCheck` 合在 `check.ts`；`R2`：四分组单根上下文对象；`R3`：第 1 段同批扩展 `patch_census.py`；`R4`：分 5 段提交）；附录 A 的补写由编码方 `claude-code` 作为第 0 步完成

---

## 0. 问题与目标一句话

`compiler/src/verify/decl_check.ts` 已膨胀至 **10,281 行（593,196 字节）**，其中单个函数 `checkDeclRules`（`:1588`–`:9927`，8,340 行）以大闭包形态包裹了 **258 个内部 `const` / `function` / `let` 定义**和 **20 段主流程执行块**，共享数十个闭包绑定，导致定位一条规则需跨数千行追闭包状态、并行任务被迫串行、同类规则边界模糊易散落多份（如刚收口的[用户算符调用统一判定](./user_op_call_unification_design.md) `:15`–`:28`）。

**目标结构：** 在**行为 100% 不变（每段 `impact_scan` 四类差异全为 0、`regress` 全绿）**的前提下：
1. 把 `checkDeclRules` 内真正跨模块共享的状态收敛为一个显式、分四组且带字段上限的上下文对象 `DeclCheckCtx`（`in` / `ledger` / `state` / `cache`），单模块局部表留在模块内，编译期常量提升为只读顶层常量；
2. 按语义职责将 `decl_check.ts` 拆分为 `verify/decl_check/` 下的 **18 个高内聚子模块 + 1 个薄编排入口 `verify/decl_check.ts`**（不留任何 `export ... from` 转发层、不留重复定义、不建双向同步桥接、不新增未登记模块级可变状态）；
3. 经 TypeScript AST 强连通分量（Tarjan SCC）实测证明：**`synth` 与 `check` 之间实为单向依赖（`check → synth`，无反向边）**，全套 19 个文件中 17 个构成严格有向无环图（DAG），仅 `call_sig.ts ↔ synth.ts`（`sigOf ↔ synth`）保留唯一一对语言级互递归（ESM 函数声明提升，加载期零求值）。

---

## 1. 基准与现状断言（SOP §4.2 第 1 项）

### 1.1 基准哈希、文件规模、变更频次与基线门禁

在仓库根执行以下命令：

```bash
git rev-parse --short HEAD && git rev-parse --short e97a8c34 \
  && git diff --numstat e97a8c34 HEAD -- compiler/src/verify/decl_check.ts \
  && wc -l -c compiler/src/verify/decl_check.ts compiler/src/backend/js/gen.ts \
  && git log --oneline --since="2026-11-01" -- compiler/src/verify/decl_check.ts | wc -l \
  && python3 docs/tests/patch_census.py compiler \
  && (cd compiler && node tools/check_perf_guard.ts)
```

原样输出（取自 `0caf49ce`；与 v1 相比：`decl_check.ts` +127 行，`R` 列 140 → 143 是 P-28 写进注释的附录 C 裁定编号 `R1`～`R3`，`build.ts` 的 `F` 1 → 2、`ownership_checker.ts` 的 `R` 11 → 12 来自同批；`--since` 计数 158 → 164；耗时守卫三项数值为本机实测，阈值不变）：

```text
0caf49ce
e97a8c34
136	9	compiler/src/verify/decl_check.ts
 10281 593196 compiler/src/verify/decl_check.ts
  3800 186353 compiler/src/backend/js/gen.ts
 14081 779549 total
164
| 文件 | S | F | T | R | W | K | G |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
| `backend/js/gen.ts` | 9 | 4 | 0 | 54 | 12 | 10 | 1 |
| `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
| `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
| `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
| `verify/borrow_cfg/build.ts` | 12 | 2 | 1 | 2 | 14 | 0 | 1 |
| `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 9 | 0 | 0 |
| `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
| `verify/decl_check.ts` | 5 | 3 | 4 | 143 | 34 | 0 | 6 |
| `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
| `verify/ownership_checker.ts` | 14 | 6 | 1 | 12 | 11 | 22 | 0 |
| **合计** | 51 | 22 | 6 | 271 | 103 | 36 | 9 |
ok   opt16 0.25 秒（阈值 3 秒）
ok   add500 0.46 秒（阈值 2 秒）
ok   meth400 1.30 秒（阈值 5 秒）
检查耗时守卫：3 个探针全部在阈值内
```

### 1.2 `checkDeclRules` 起止行与内部定义精确计数

用项目自带的 `typescript` 解析 `src/verify/decl_check.ts` 统计 `checkDeclRules` 起止行与直接子语句分类：

```bash
(cd compiler && node --input-type=module <<'EOF'
import ts from "typescript";
import { readFileSync } from "node:fs";
const sf = ts.createSourceFile("decl_check.ts", readFileSync("src/verify/decl_check.ts", "utf8"), ts.ScriptTarget.ES2024, true);
const ln = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;
const fn = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "checkDeclRules");
const c = { constVal: 0, constFn: 0, letVar: 0, letFn: 0, fnDecl: 0, typeAlias: 0, iface: 0, execStmt: 0 };
for (const st of fn.body.statements) {
  if (ts.isFunctionDeclaration(st)) c.fnDecl++;
  else if (ts.isTypeAliasDeclaration(st)) c.typeAlias++;
  else if (ts.isInterfaceDeclaration(st)) c.iface++;
  else if (ts.isVariableStatement(st)) {
    const isC = (st.declarationList.flags & ts.NodeFlags.Const) !== 0;
    for (const d of st.declarationList.declarations) {
      const isF = !!(d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)));
      if (isC) c[isF ? "constFn" : "constVal"]++;
      else c[isF ? "letFn" : "letVar"]++;
    }
  } else c.execStmt++;
}
console.log(`checkDeclRules: :${ln(fn.getStart(sf))}-${ln(fn.getEnd())} (${ln(fn.getEnd()) - ln(fn.getStart(sf)) + 1} lines), params=${fn.parameters.length}`);
console.log(JSON.stringify({ ...c, totalConstFnLet: c.constVal + c.constFn + c.letVar + c.letFn + c.fnDecl }));
EOF
)
```

原样输出：

```text
checkDeclRules: :1588-9927 (8340 lines), params=6
{"constVal":37,"constFn":148,"letVar":8,"letFn":0,"fnDecl":65,"typeAlias":1,"iface":2,"execStmt":20,"totalConstFnLet":258}
```

现状结构三段切面（行号取自 `0caf49ce`；与 v1 相比 `checkDeclRules` 多 3 个 `fnDecl`：`derefOf`（P-28）、`warnDiscardedDeref`（P-28）、`showElem`（P-27），顶层多 1 个诊断码常量 `W0305`，共享绑定与执行块数不变）：
- `:1`–`:1586`：import（`:26`–`:79`）、顶层钩子与诊断码表（`:85`–`:224`）、声明索引 `buildIndex` 与 `impl` 模式匹配（`:227`–`:1320`）、类型与字面量纯工具（`:1325`–`:1519`）、包级重叠检查 `checkPackageImplOverlap`（`:1528`–`:1586`）。
- `:1588`–`:9927`：`checkDeclRules` 单函数闭包（6 个形参；258 个 `const`/`function`/`let`：其中 213 个内部函数 `148 constFn + 65 fnDecl`，0 个 `letFn`，37 个非函数 `const`，8 个 `let`；另有 1 个 `type`、2 个 `interface`、20 段直接执行语句）。
- `:9933`–`:10281`：文件底部已经是顶层定义的 `keyOf`（`:9934`）、`checkTraitImpl` 及其关系域蕴含辅助（`:9944`–`:10179`）、`checkErrorDecl`（`:10181`–`:10281`）。

---

## 2. 闭包状态清单与上下文对象设计（本卡核心）

### 2.1 查全方法与可复现 AST 符号级审计脚本

**为什么不用缩进正则：** `checkDeclRules` 内大量内部函数形参使用了与外层同名的局部标识符（如 `ctx`、`d`、`t`、`e`、`m`、`env`），且存在对象字面量简写属性与多行链式调用（`notes.callInst.set(...)`），纯文本/缩进扫描既会因同名遮蔽误报，也会漏掉简写属性引用。

**查全方法：** 使用 `typescript` 编译器语义层（`ts.createProgram` + `TypeChecker`）：
1. 收集两类目标符号，合计 **54 项**（零遗漏）：
   - 文件顶层状态/钩子对象 **3 项**（`:85` `tyWriteAudit`、`:91` `probeInvariantCheck`、`:93` `typedCore`；文件顶层其余声明均为纯函数、类型或编译期常量）；
   - `checkDeclRules` 的全部 **6 个形参** + 函数体直接子语句中的全部 **37 个非函数 `const`** + 全部 **8 个 `let`**（§1.2 已核实 `letFn = 0`，无函数指针型可变绑定）。
2. 遍历 `checkDeclRules` 体内全部 213 个内部函数与 20 段主流程语句（标记为 `<main:起-止>`），经 `checker.getSymbolAtLocation` 与 `getShorthandAssignmentValueSymbol` 精确消解每个标识符引用，按三类归档：
   - `w=[...]`：变量重赋值（`x = ...`、`x++` 等）；
   - `m=[...]`：容器或属性原地改写（`.set` / `.add` / `.push` / `.delete` / `.clear` 等变异方法，或 `x.p = ...`）；
   - `r=[...]`：读取引用。

将以下脚本保存为任意路径（如 `/tmp/closure_audit.ts`），在 `compiler/` 目录下运行 `node /tmp/closure_audit.ts` 即可一字不差复现：

```ts
// 在 compiler/ 目录下运行：node <本脚本路径>（可放在 /tmp 等任意临时目录）
import { createRequire } from "node:module";
import { join } from "node:path";
import type * as TS from "typescript";

const ts = createRequire(join(process.cwd(), "package.json"))("typescript") as typeof TS;
const file = join(process.cwd(), "src/verify/decl_check.ts");
const prog = ts.createProgram([file], {
  target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext, allowImportingTsExtensions: true,
  noEmit: true, skipLibCheck: true, strict: true,
});
const checker = prog.getTypeChecker();
const sf = prog.getSourceFile(file)!;
const ln = (p: number) => sf.getLineAndCharacterOfPosition(p).line + 1;
const MUTS = new Set(["set", "add", "delete", "clear", "push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);

const fn = sf.statements.find((s): s is TS.FunctionDeclaration => ts.isFunctionDeclaration(s) && s.name?.text === "checkDeclRules")!;
type Rec = { line: number; kind: string; name: string; w: Set<string>; m: Set<string>; r: Set<string> };
const bySym = new Map<TS.Symbol, Rec>();
const list: Rec[] = [];
const reg = (id: TS.Identifier, kind: string) => {
  const sym = checker.getSymbolAtLocation(id)!;
  const rec: Rec = { line: ln(id.getStart(sf)), kind, name: id.text, w: new Set(), m: new Set(), r: new Set() };
  bySym.set(sym, rec); list.push(rec);
};

for (const st of sf.statements) {
  if (!ts.isVariableStatement(st)) continue;
  const isLet = (st.declarationList.flags & ts.NodeFlags.Let) !== 0;
  for (const d of st.declarationList.declarations) {
    if (!ts.isIdentifier(d.name)) continue;
    const txt = d.initializer?.getText(sf) ?? "";
    if (isLet || txt.startsWith("new Weak") || txt.startsWith("{ cb:") || txt.startsWith("{ on:")) reg(d.name, "mod-state");
  }
}
for (const p of fn.parameters) if (ts.isIdentifier(p.name)) reg(p.name, "param");

type Owner = { label: string; node: TS.Node; selfSym?: TS.Symbol };
const owners: Owner[] = [];
for (const st of fn.body!.statements) {
  const s = ln(st.getStart(sf)), e = ln(st.getEnd());
  if (ts.isFunctionDeclaration(st) && st.name) {
    owners.push({ label: st.name.text, node: st, selfSym: checker.getSymbolAtLocation(st.name) });
  } else if (ts.isVariableStatement(st)) {
    const isConst = (st.declarationList.flags & ts.NodeFlags.Const) !== 0;
    for (const d of st.declarationList.declarations) {
      if (!ts.isIdentifier(d.name)) continue;
      const isFn = !!(d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)));
      if (!isFn) reg(d.name, isConst ? "const" : "let");
      owners.push({ label: d.name.text, node: d, selfSym: checker.getSymbolAtLocation(d.name) });
    }
  } else if (!ts.isTypeAliasDeclaration(st) && !ts.isInterfaceDeclaration(st)) {
    owners.push({ label: `<main:${s}-${e}>`, node: st });
  }
}

for (const ow of owners) {
  const visit = (n: TS.Node): void => {
    if (ts.isShorthandPropertyAssignment(n)) {
      const sym = checker.getShorthandAssignmentValueSymbol(n);
      const rec = sym ? bySym.get(sym) : undefined;
      if (rec && sym !== ow.selfSym) rec.r.add(`${ow.label}:${ln(n.getStart(sf))}`);
      return;
    }
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isDecl = ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p)) && p.name === n) ||
        (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n);
      if (!isDecl) {
        const sym = checker.getSymbolAtLocation(n);
        const rec = sym ? bySym.get(sym) : undefined;
        if (rec && (sym !== ow.selfSym || !ts.isVariableDeclaration(ow.node))) {
          const at = `${ow.label}:${ln(n.getStart(sf))}`;
          if ((ts.isBinaryExpression(p) && p.left === n && p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && p.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
              ((ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) && p.operand === n && (p.operator === ts.SyntaxKind.PlusPlusToken || p.operator === ts.SyntaxKind.MinusMinusToken))) {
            rec.w.add(at);
          } else {
            let cur: TS.Node = n;
            while (cur.parent && ((ts.isPropertyAccessExpression(cur.parent) && cur.parent.expression === cur) || (ts.isElementAccessExpression(cur.parent) && cur.parent.expression === cur) || ts.isNonNullExpression(cur.parent))) cur = cur.parent;
            const cp = cur.parent;
            const isMut = cur !== n && cp && (
              (ts.isBinaryExpression(cp) && cp.left === cur && cp.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && cp.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
              ((ts.isPrefixUnaryExpression(cp) || ts.isPostfixUnaryExpression(cp)) && cp.operand === cur && (cp.operator === ts.SyntaxKind.PlusPlusToken || cp.operator === ts.SyntaxKind.MinusMinusToken)) ||
              (ts.isDeleteExpression(cp) && cp.expression === cur) ||
              (ts.isCallExpression(cp) && cp.expression === cur && ts.isPropertyAccessExpression(cur) && MUTS.has(cur.name.text))
            );
            if (isMut) rec.m.add(at); else rec.r.add(at);
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  if (ts.isVariableDeclaration(ow.node)) { if (ow.node.initializer) visit(ow.node.initializer); }
  else visit(ow.node);
}

for (const rec of list) {
  console.log(`:${rec.line}\t${rec.kind}\t${rec.name}\tw=[${[...rec.w].join(",")}]\tm=[${[...rec.m].join(",")}]\tr=[${[...rec.r].join(",")}]`);
}
console.log(`TOTAL=${list.length}`);
```

原样输出（55 行，未删改任何一行；取自 `0caf49ce`。与 v1 逐项对照：**仍是 54 项，没有新增、没有消失的共享绑定**，只有行号随 P-27 / P-28 的插入整体后移；新增的 3 个内部函数 `derefOf`、`warnDiscardedDeref`、`showElem` 都只读 `ctx` 与 `diag`，没有引入新的闭包状态，所以第 II / III / IV 组归属表不增行）：

```text
:85	mod-state	tyWriteAudit	w=[]	m=[]	r=[synthSettled:4843]
:91	mod-state	probeInvariantCheck	w=[]	m=[]	r=[check:8864,<main:9924-9924>:9924]
:93	mod-state	typedCore	w=[]	m=[<main:1600-1600>:1600]	r=[]
:1589	param	file	w=[]	m=[]	r=[<main:1600-1600>:1600,idx:1606,curModKey:1608,<main:1743-1772>:1762,<main:2262-2270>:2263,<main:2262-2270>:2267,<main:2262-2270>:2269,<main:2274-2291>:2274,<main:2858-2858>:2858,<main:2872-2886>:2872,<main:2889-2897>:2889,probeExprs:4990,anyTypeParamNames:6063,<main:6755-6769>:6755,moduleGated:7008,moduleGated:7009,<main:9533-9804>:9533,<main:9841-9877>:9873,<main:9882-9920>:9919]
:1590	param	blueprints	w=[]	m=[]	r=[idx:1606,anyTypeParamNames:6063,<main:6755-6769>:6755]
:1591	param	fileStem	w=[]	m=[]	r=[<main:2262-2270>:2264,<main:2262-2270>:2265,<main:2262-2270>:2266,<main:2262-2270>:2267]
:1592	param	priorDiags	w=[]	m=[]	r=[isExternalType:6105,errReportedAt:7001]
:1594	param	declRefs	w=[]	m=[]	r=[checkFieldAccess:4278,synthRaw:5207,onResolvedModule:6775,modFnOf:6783,hostNameOf:6795]
:1596	param	pkgLabels	w=[]	m=[]	r=[idx:1606]
:1598	const	out	w=[]	m=[diag:1628]	r=[diag:1625,probeGuard:5008,errReportedAt:7001,checkRulesAt:7831,checkRulesAt:7855,<main:9926-9926>:9926]
:1602	const	notes	w=[]	m=[putCallInst:1687,putCtorInst:1691]	r=[noteCall:1696,noteCtor:1725,probeGuard:5011,<main:9833-9833>:9833,<main:9834-9834>:9834,<main:9835-9838>:9837,<main:9841-9877>:9849]
:1606	const	idx	w=[]	m=[]	r=[predIx:1613,expandTypeAlias:1737,<main:1743-1772>:1745,<main:1743-1772>:1749,evalConstDeclByKey:1861,evalConstVal:1925,evalConstVal:1940,evalConstVal:1947,evalConstVal:1959,evalConstVal:1962,evalConstVal:1966,<main:2194-2197>:2194,checkErasureLeaf:2253,<main:2274-2291>:2286,extractBounds:2301,satisfiesTrait:2378,satisfiesTrait:2379,satisfiesTrait:2383,satisfiesTrait:2388,satisfiesTrait:2398,satisfiesTrait:2413,satisfiesTrait:2417,satisfiesTrait:2428,computeCandidateSet:2516,computeCandidateSet:2530,implBoundFailures:2636,traitImplFor:2658,checkConstGenericArg:2685,walkTypes:2773,walkTypes:2797,walkTypes:2815,walkTypes:2836,<main:2889-2897>:2893,<main:2917-2924>:2917,variantOf:2961,variantOf:2969,memCallKind:3018,hasUnresolvedTraitBound:3040,findTraitBoundMethod:3049,findTraitBoundOperator:3065,resolveNominalHost:3118,instantiateSig:3314,errorSynthMethod:3354,sigOf:3482,sigOf:3577,sigOf:3646,sigOf:3647,sigOf:3683,sigOf:3692,sigOf:3694,sigOf:3695,sigOf:3773,sigOf:3812,sigOf:3813,sigOf:3828,sigOf:3854,sigOf:3857,sigOf:3858,genericArityOf:3973,genericArityOf:3983,genericArityOf:3985,genericArityOf:4000,errorCmpHint:4015,calleeDeclOf:4034,calleeDeclOf:4038,calleeDeclOf:4043,candidateSupportsMethod:4097,candConstDecl:4101,candConstDecl:4103,checkMethodOrAssocCall:4115,checkMethodOrAssocCall:4116,checkMethodOrAssocCall:4126,checkMethodOrAssocCall:4138,checkMethodOrAssocCall:4141,checkMethodOrAssocCall:4145,checkMethodOrAssocCall:4148,checkMethodOrAssocCall:4149,checkMethodOrAssocCall:4153,checkMethodOrAssocCall:4183,checkMethodOrAssocCall:4193,checkMethodOrAssocCall:4214,checkMethodOrAssocCall:4242,checkMethodOrAssocCall:4248,checkMethodOrAssocCall:4251,checkMethodOrAssocCall:4259,checkFieldAccess:4282,checkFieldAccess:4283,checkFieldAccess:4303,checkFieldAccess:4308,checkFieldAccess:4309,checkFieldAccess:4314,checkFieldAccess:4315,checkFieldAccess:4321,checkFieldAccess:4343,checkFieldAccess:4359,checkFieldAccess:4361,lvalueType:4441,mayBeIterable:4491,mayBeIterable:4494,evalArrayLenExpr:4643,memberTyOf:4728,memberTyOf:4742,synthRaw:5109,synthRaw:5112,synthRaw:5115,synthRaw:5227,synthRaw:5254,synthRaw:5265,synthRaw:5267,synthRaw:5340,synthRaw:5367,checkPattern:5454,isRefutable:5516,bindPattern:5536,bindPattern:5542,bindPattern:5558,checkPatternShape:5634,checkPatternShape:5641,checkPatternShape:5682,checkPatternShape:5694,checkExhaustive:5762,checkExhaustive:5771,checkExhaustive:5780,checkConstruct:5812,checkConstruct:5877,checkConstruct:5883,matchExhaustive:5940,matchExhaustive:5947,isNominal:6032,isNominal:6041,isNominal:6043,resolveTypeName:6094,provablyDistinct:6108,raiseSourceNames:6528,memberVisible:6801,memberVisible:6803,hostVisible:6805,hostVisible:6806,probeRef:6831,probeRef:6832,probeRef:6846,probeRef:6871,probeRef:6875,probeRef:6896,probeRef:6897,typeNameCallee:7015,typeNameCallee:7016,opCallOf:7192,opCallOf:7219,opCallOf:7220,opCallOf:7221,leafCompat:7321,leafCompat:7387,leafCompat:7454,leafCompat:7465,userCallee:7656,checkRulesAt:7793,checkRulesAt:7809,checkRulesAt:7819,checkRulesAt:8223,checkRulesAt:8228,checkRulesAt:8261,checkRulesAt:8289,checkRulesAt:8320,checkRulesAt:8324,checkRulesAt:8458,checkRulesAt:8497,checkRulesAt:8629,checkRulesAt:8630,stmtCheck:8998,<main:9533-9804>:9602,<main:9533-9804>:9622,<main:9533-9804>:9631,<main:9533-9804>:9657,<main:9533-9804>:9672,<main:9533-9804>:9689,<main:9533-9804>:9693,<main:9533-9804>:9712,<main:9533-9804>:9727,<main:9533-9804>:9741,<main:9841-9877>:9842,<main:9882-9920>:9884]
:1608	const	curModKey	w=[]	m=[]	r=[uOf:1609,declTy:1612]
:1613	const	predIx	w=[]	m=[]	r=[evalConstVal:1959,checkErasureLeaf:2233,checkErasureLeaf:2242,satisfiesTrait:2339,walkTypes:2754,checkConstruct:5840,checkRulesAt:7808,checkRulesAt:8261,checkRulesAt:8487,checkRulesAt:8522,operatorShapeError:9382,<main:9533-9804>:9777]
:1784	const	DISCRETE_CONST_SCALARS	w=[]	m=[]	r=[walkTypes:2726]
:1852	const	constValCache	w=[]	m=[evalConstDeclByKey:1873]	r=[evalConstDeclByKey:1860]
:1853	const	reportedConstCycles	w=[]	m=[evalConstDeclByKey:1865]	r=[evalConstDeclByKey:1864,probeGuard:5012]
:2273	const	generics	w=[]	m=[<main:2274-2291>:2277,<main:2274-2291>:2280,<main:2274-2291>:2289]	r=[walkTypes:2803]
:2327	let	activeCandidateSets	w=[walkTypes:2818,walkTypes:2843,checkRulesAt:8562,checkRulesAt:8579,visitFn:9497,visitFn:9509]	m=[]	r=[satisfiesTrait:2347,implBoundFailures:2631,walkTypes:2817,checkRulesAt:8553,visitFn:9487]
:2505	const	INT_SET	w=[]	m=[]	r=[stmtCheck:9167,stmtCheck:9168,stmtCheck:9209,stmtCheck:9242]
:2697	const	seen	w=[]	m=[walkTypes:2706]	r=[walkTypes:2705]
:2888	const	typeIdEntries	w=[]	m=[<main:2889-2897>:2894,checkRulesAt:7820]	r=[probeGuard:5009,<main:9806-9812>:9806]
:2899	const	fnTypeidParams	w=[]	m=[<main:2917-2924>:2922]	r=[checkRulesAt:8233]
:2953	let	ctx	w=[checkRulesAt:8554,checkRulesAt:8578,stmtCheck:9337,stmtCheck:9338,visitFn:9488,visitFn:9508,<main:9533-9804>:9549,<main:9533-9804>:9558,<main:9533-9804>:9798,<main:9533-9804>:9800]	m=[]	r=[notePh:1654,checkErasureLeaf:2250,satisfiesTrait:2339,traitImplFor:2656,hasUnresolvedTraitBound:3037,findTraitBoundMethod:3046,findTraitBoundOperator:3062,unifyForParam:3155,instantiateSig:3233,instantiateSig:3235,instantiateSig:3242,instantiateSig:3322,instantiateSig:3324,instantiateSig:3328,memberCallSig:3407,sigOf:3601,sigOf:3630,sigOf:3712,sigOf:3715,sigOf:3718,sigOf:3730,sigOf:3758,genericArityOf:3993,calleeDeclOf:4042,isTraitValueMethodAllowed:4085,isTraitValueMethodAllowed:4086,isTraitValueMethodAllowed:4087,checkMethodOrAssocCall:4115,checkMethodOrAssocCall:4121,checkMethodOrAssocCall:4122,checkMethodOrAssocCall:4226,checkMethodOrAssocCall:4227,checkFieldAccess:4282,checkFieldAccess:4288,checkFieldAccess:4289,checkFieldAccess:4339,checkFieldAccess:4340,mayBeIterable:4487,evalArrayLenExpr:4643,evalArrayLenExpr:4646,memberTyOf:4724,memberTyOf:4725,synthRaw:5107,synthRaw:5204,synthRaw:5227,synthRaw:5229,synthRaw:5230,checkPatternShape:5589,checkPatternShape:5598,checkPatternShape:5613,checkConstruct:5812,checkConstruct:5819,checkConstruct:5840,unknownTypeName:6115,compatCo:6312,compatCo:6315,typeArgCompat:6366,typeSame:6399,typeSame:6412,typeSame:6413,checkErrorChannel:6514,checkErrorChannel:6518,checkErrorChannel:6520,litRangeCheck:6611,litTargets:6641,badLitCandidate:6647,badLitCandidate:6649,litOpenName:6657,literalCompatCo:6679,literalCompatCo:6694,literalCompatCo:6701,literalCompatCo:6703,literalCompatCo:6710,hostVisible:6805,probeRef:6831,probeRef:6860,probeRef:6861,probeRef:6897,typeNameCallee:7013,opCallOf:7202,opCallOf:7214,fenceRootInfo:7289,leafCompat:7435,noteGenericFnValue:7509,checkBinaryCompat:7628,checkRulesAt:7784,checkRulesAt:7947,checkRulesAt:8023,checkRulesAt:8027,checkRulesAt:8036,checkRulesAt:8037,checkRulesAt:8055,checkRulesAt:8118,checkRulesAt:8124,checkRulesAt:8217,checkRulesAt:8243,checkRulesAt:8252,checkRulesAt:8438,checkRulesAt:8443,checkRulesAt:8487,checkRulesAt:8497,checkRulesAt:8499,checkRulesAt:8501,checkRulesAt:8552,checkRulesAt:8562,checkRulesAt:8649,checkRulesAt:8650,checkRulesAt:8651,checkRulesAt:8672,stmtCheck:9004,stmtCheck:9115,stmtCheck:9116,stmtCheck:9117,stmtCheck:9167,stmtCheck:9168,stmtCheck:9209,stmtCheck:9242,stmtCheck:9336,stmtCheck:9337,visitFn:9486,visitFn:9497,<main:9533-9804>:9548,<main:9533-9804>:9797,<main:9533-9804>:9798]
:3206	let	instUndet	w=[instantiateSig:3345]	m=[]	r=[memberCallSig:3436,sigOf:3501,sigOf:3547,sigOf:3588,sigOf:3612,sigOf:3660,sigOf:3745,sigOf:3797,sigOf:3902,sigOf:3922,probeGuard:5014,probeGuard:5023,probeGuard:5025,noteGenericFnValue:7520,checkRulesAt:8393]
:3208	const	assocAmbig	w=[]	m=[sigOf:3833]	r=[sigOf:3833,probeGuard:5011,reportUnprovable:7051,<main:9835-9838>:9835]
:3210	const	assocOverlap	w=[]	m=[sigOf:3844]	r=[probeGuard:5012,<main:9835-9838>:9836]
:4053	const	NULL_ARG_FIX	w=[]	m=[]	r=[leafCompat:7411,checkArgs:7766]
:4068	const	BUILTIN_HOSTS	w=[]	m=[]	r=[checkMethodOrAssocCall:4137,checkMethodOrAssocCall:4240,checkFieldAccess:4357,hostVisible:6805,typeNameCallee:7014,unaryOp:7277,checkRulesAt:8615,stmtCheck:9036]
:4806	let	settleCover	w=[inSettleExtent:4809,inSettleExtent:4810]	m=[]	r=[inSettleExtent:4808,settleOptChains:4814]
:4977	let	probeAll	w=[probeExprs:4991]	m=[]	r=[probeExprs:4979]
:6052	const	WIDEN	w=[]	m=[]	r=[compatCo:6340]
:6058	const	anyTypeParamNames	w=[]	m=[]	r=[litOpenName:6658]
:6077	const	FORBIDDEN_HEADS	w=[]	m=[]	r=[litOpenName:6656]
:6078	const	STR_NAMES	w=[]	m=[]	r=[mayBeIterable:4494,elemOf:4508,resolveTypeName:6093,compatCo:6334,isScalarLike:6531,literalCompatCo:6720]
:6080	const	SPECIAL_NAMES	w=[]	m=[]	r=[resolveTypeName:6093]
:6083	const	GENERIC_NOMINAL_BUILTINS	w=[]	m=[]	r=[resolveTypeName:6093]
:6147	const	normalize	w=[]	m=[]	r=[compatCo:6173,compatCo:6174,typeSame:6385,typeSame:6386,noteCompat:7103,valueOperand:7127]
:6734	const	DEFERRED_CTORS	w=[]	m=[]	r=[deferredOwnerIn:6813,probeRef:6855]
:6735	const	importedNames	w=[]	m=[<main:6755-6769>:6759,<main:6755-6769>:6760,<main:6755-6769>:6765]	r=[checkConstruct:5885,resolveTypeName:6095,isExternalType:6103,probeRef:6844,probeRef:6851,probeRef:6898,stmtCheck:9096,<main:9533-9804>:9741]
:6737	const	importPathSegs	w=[]	m=[<main:6755-6769>:6761]	r=[unresolvedHost:4385,checkConstruct:5885,probeRef:6844,probeRef:6851,probeRef:6898,stmtCheck:9096]
:6739	const	importCAliases	w=[]	m=[<main:6755-6769>:6766]	r=[extSourceOf:6752]
:6808	let	lastGatedOwner	w=[gatedBy:6809]	m=[]	r=[unresolvedHost:4386,reportUnprovable:7046]
:6993	const	NUMERIC_WANTS	w=[]	m=[]	r=[reportUnprovable:7055,checkBinaryCompat:7588,checkBinaryCompat:7605]
:7007	const	moduleGated	w=[]	m=[]	r=[<main:9815-9819>:9815]
:7010	const	gatedPending	w=[]	m=[unresolvedHost:4386,reportUnprovable:7046]	r=[probeGuard:5010,<main:9815-9819>:9816]
:7088	let	pendingUnprovable	w=[check:8869,check:8873]	m=[]	r=[reportUnprovable:7084,check:8867]
:7169	const	CMP_OPS	w=[]	m=[]	r=[opCallOf:7212,opCallOf:7219]
:7570	const	BIN_ARITH	w=[]	m=[]	r=[checkBinaryCompat:7579]
:7723	let	newStackOperand	w=[checkRulesAt:8535,checkRulesAt:8544]	m=[]	r=[probeGuard:5014,probeGuard:5023,checkRulesAt:8303,checkRulesAt:8533]
:9529	const	seenOperators	w=[]	m=[]	r=[<main:9533-9804>:9728]
:9530	const	seenTraitImpls	w=[]	m=[<main:9533-9804>:9610]	r=[<main:9533-9804>:9607]
:9531	const	seenEqSources	w=[]	m=[<main:9533-9804>:9619,<main:9533-9804>:9733]	r=[<main:9533-9804>:9616,<main:9533-9804>:9730]
:9823	const	undetSeen	w=[]	m=[reportUndet:9828]	r=[reportUndet:9827]
TOTAL=54
```

*补充核对（间接传参改写 2 处，人工读代码补充确认）：*
1. `:9529` `seenOperators`：在 `:9728` 作为实参 `seenOps` 传入 `validateOperatorMethod`，在 `:9455` `seenOps.add(opKey)` 写入（仅限 `:9533`–`:9804` 顶层声明单趟循环使用）；
2. `:1606` `idx`：在 `:2194` `(idx.typeQueryContext as { evalConstInt?: ... }).evalConstInt = ...` 一次性注入常量求值回调（此后全生命周期只读）。

### 2.2 显式上下文对象 `DeclCheckCtx` 的四分组结构与防杂物袋约束

为防止上下文对象退化为什么都往里塞的“杂物袋”，并避免使用 `class` 的 `private` 可变成员触发 `patch_census.py` 的侧信道指标 `K`（`docs/tests/patch_census.py:26`），`DeclCheckCtx` 采用纯 `interface` + 工厂函数 `createDeclCheckCtx`，内部按生命周期与写权限强制分为 **4 个只读子对象**（总叶字段 **30 个**，硬上限 **≤32 个**；`R2`：用户 2026-11-19 取 A）：

```ts
export interface DeclCheckInputs {
  readonly file: ModuleFile;
  readonly blueprints: readonly ModuleFile[];
  readonly priorDiags: readonly SemaDiagnostic[];
  readonly declRefs: ReadonlyMap<object, DeclRef>;
  readonly idx: DeclIndex;
  readonly curModKey: string;
  readonly predIx: PredIndex;
  readonly anyTypeParamNames: ReadonlySet<string>;
  readonly importedNames: ReadonlySet<string>;
  readonly importPathSegs: ReadonlySet<string>;
  readonly importCAliases: ReadonlySet<string>;
  readonly moduleGated: boolean;
  readonly fnTypeidParams: ReadonlyMap<string, ReadonlySet<string>>;
}

/** 效应账本：仅允许经 `effect(dc, ...)` 写入；每一项都受 `probeGuard` 探阶段零效应断言监控 */
export interface DeclCheckLedger {
  readonly out: SemaDiagnostic[];
  readonly callInst: Map<Expr, Noted<CallInstNote>>;
  readonly ctorInst: Map<Expr, Noted<readonly TypeExpr[]>>;
  readonly assocAmbig: Map<Expr, string>;
  readonly assocOverlap: Set<Expr>;
  readonly typeIdEntries: TypeIdEntry[];
  readonly gatedPending: { readonly span: SourceSpan; readonly where: string }[];
  readonly reportedConstCycles: Set<string>;
  instUndet: readonly boolean[];
}

/** 栈式动态遍历状态：进入作用域前保存局部变量，退出时（含 try/finally）成对恢复 */
export interface DeclCheckState {
  ctx: FnCtx;
  activeCandidateSets: ReadonlyMap<string, CandSet>;
  settleCover: Set<object> | null;
  pendingUnprovable: { msg: string; span: SourceSpan }[] | null;
  newStackOperand: Expr | null;
  lastGatedOwner: string;
}

/** 幂等求值缓存：结果只取决于声明 AST 或模块 AST，不跨文件存活 */
export interface DeclCheckCache {
  readonly constValCache: Map<string, ConstVal | null>;
  probeAll: Expr[] | null;
}

export interface DeclCheckCtx {
  readonly in: DeclCheckInputs;       // 13 字段（上限 14）：构造后全生命周期只读
  readonly ledger: DeclCheckLedger;   //  9 字段（上限 10）：全部纳入 probeGuard 监控
  readonly state: DeclCheckState;     //  6 字段（上限  6）：栈式保存/恢复状态
  readonly cache: DeclCheckCache;     //  2 字段（上限  2）：纯幂等缓存
}
```

### 2.3 全部 54 项绑定逐项归属总表

#### 第 I 组：文件顶层钩子与弱引用表（3 项）

| 位置（`decl_check.ts`） | 名称与类型 | 谁写 / 改 | 谁读 | 拆分后归属 |
| :--- | :--- | :--- | :--- | :--- |
| `:85` | `tyWriteAudit: { cb: ... \| null }`（E36 写入审计回调槽） | 仅外部工具 `tools/ty_audit.ts:152` 写 | `synthSettled` (`:4843`) | 迁至 `decl_check/synth.ts` 顶层导出（唯一定义处） |
| `:91` | `probeInvariantCheck: { on: boolean }`（探阶段纯性测试开关） | 仅测试 `tests/core/typed_core_tests.ts:267,291,296,304` 写 | `check` (`:8864`)、`<main:9924-9924>` (`:9924`) | 迁至 `decl_check/probe_guard.ts` 顶层导出（唯一定义处；附录 A `m2`） |
| `:93` | `typedCore: WeakSet<object>`（已定型 Core 模块标记，已在 `state_reset.ts:56` 豁免登记） | `checkDeclRules` 入口 (`:1600` `.add(file)`) | `backend/js/gen.ts:340` | **留在入口 `verify/decl_check.ts`**（`state_reset.ts:56` 登记键无需改动） |

#### 第 II 组：进入 `DeclCheckCtx` 的跨模块共享绑定（29 项 → 30 个叶字段，其中 `notes` 拆为两张表）

| 位置（`decl_check.ts`） | 原绑定名 | 类型或用途 | 谁写 / 改 | 谁读（摘要，全集见 §2.1 输出） | 拆分后归属字段 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `:1589` | `file` (param) | `ModuleFile`：当前被检 Core 模块 | 无 | 入口、预扫、主遍历、末尾结算、`probeExprs` 等 16 处 | `dc.in.file` |
| `:1590` | `blueprints` (param) | `readonly ModuleFile[]`：配对蓝图与导入闭包声明 | 无 | `buildIndex` (`:1606`)、`anyTypeParamNames` (`:6063`)、导入名收集 (`:6755`) | `dc.in.blueprints` |
| `:1592` | `priorDiags` (param) | `readonly SemaDiagnostic[]`：名字解析先行诊断 | 无 | `isExternalType` (`:6105`)、`errReportedAt` (`:7001`) | `dc.in.priorDiags` |
| `:1594` | `declRefs` (param) | `ReadonlyMap<object, DeclRef>`：模块限定路径解析结果（`D48`） | 无 | `checkFieldAccess`、`synthRaw`、`onResolvedModule`、`modFnOf`、`hostNameOf` | `dc.in.declRefs` |
| `:1606` | `idx` | `DeclIndex`：声明与 `impl` 实体索引 | `:2194` 挂接一次 `evalConstInt` | 全检查器 61 个函数/块只读查询 | `dc.in.idx` |
| `:1608` | `curModKey` | `string`：被检文件模块键 | 无 | `uOf` (`:1609`)、`declTy` (`:1612`) | `dc.in.curModKey` |
| `:1613` | `predIx` | `PredIndex`：类型谓词结构索引 | 无 | `evalConstVal`、`checkErasureLeaf`、`satisfiesTrait`、`walkTypes`、`checkConstruct`、`checkRulesAt`、`operatorShapeError`、`<main:9650>` | `dc.in.predIx` |
| `:6058`–`:6074` | `anyTypeParamNames` | `ReadonlySet<string>`：文件与蓝图内出现过的全部类型形参名 | 构造期 IIFE 一次生成 | `litOpenName` (`:6658`) | `dc.in.anyTypeParamNames` |
| `:6735` | `importedNames` | `Set<string>`：导入可用名集合 | 构造期 `<main:6755-6769>` 一次填充 | `checkConstruct`、`resolveTypeName`、`isExternalType`、`probeRef`、`stmtCheck`、`<main:9614>` | `dc.in.importedNames`（对外暴露 `ReadonlySet`） |
| `:6737` | `importPathSegs` | `Set<string>`：导入路径各段名集合 | 构造期 `<main:6755-6769>` 一次填充 | `unresolvedHost`、`checkConstruct`、`probeRef`、`stmtCheck` | `dc.in.importPathSegs`（对外暴露 `ReadonlySet`） |
| `:6739` | `importCAliases` | `Set<string>`：`import c` 别名集合 | 构造期 `<main:6755-6769>` 一次填充 | `extSourceOf` (`:6752`) | `dc.in.importCAliases`（对外暴露 `ReadonlySet`） |
| `:7007`–`:7009` | `moduleGated` | `boolean`：本模块是否命中 `E0109` 特性门禁 | 无 | `<main:9815-9819>` 结算 `gatedPending` | `dc.in.moduleGated` |
| `:2899` | `fnTypeidParams` | `Map<string, ReadonlySet<string>>`：函数体内作 `typeid(T)` 目标的形参集合 | 构造期 `<main:2917-2924>` 一次扫描 | `checkRulesAt` (`:8233`) | `dc.in.fnTypeidParams`（对外暴露 `ReadonlyMap`） |
| `:1598` | `out` | `SemaDiagnostic[]`：本趟产生的诊断列表 | `diag` (`:1628` 经 `effect`) | `diag` 去重、`probeGuard`、`errReportedAt`、`checkRulesAt` (`:7831,:7855`)、入口返回 | `dc.ledger.out` |
| `:1602`–`:1605` | `notes` | `{ callInst, ctorInst }`：泛型调用/构造多趟归并记账表 | `putCallInst` (`:1687`)、`putCtorInst` (`:1691`)（均经 `effect`） | `noteCall`、`noteCtor`、`probeGuard`、末尾未定形参结算与泛型函数作值扫描 | `dc.ledger.callInst`、`dc.ledger.ctorInst` |
| `:3208` | `assocAmbig` | `Map<Expr, string>`：多候选关联函数待消解表 | `sigOf` (`:3833` 经 `effect`) | `sigOf`、`probeGuard`、`reportUnprovable` (`:7051`)、末尾 `E0518` 结算 (`:9835`) | `dc.ledger.assocAmbig` |
| `:3210` | `assocOverlap` | `Set<Expr>`：已报重叠抑制 `E0518` 的调用节点集 | `sigOf` (`:3844` 经 `effect`) | `probeGuard`、末尾 `E0518` 结算 (`:9836`) | `dc.ledger.assocOverlap` |
| `:2888` | `typeIdEntries` | `TypeIdEntry[]`：`typeid` 指纹碰撞检测条目 | 顶层预登记 (`:2894`)、`checkRulesAt` (`:7820` 经 `effect`) | `probeGuard`、`E0341` 碰撞结算 (`:9806`) | `dc.ledger.typeIdEntries` |
| `:7010` | `gatedPending` | `{ span, where }[]`：延迟域接触挂起队列 | `unresolvedHost` (`:4386`)、`reportUnprovable` (`:7046`)（均经 `effect`） | `probeGuard`、末尾 `E0348` 补报 (`:9816`) | `dc.ledger.gatedPending` |
| `:1853` | `reportedConstCycles` | `Set<string>`：已报 `E0342` 的常量环去重集 | `evalConstDeclByKey` (`:1865` 经 `effect`) | `evalConstDeclByKey` (`:1864`)、`probeGuard` (`:5012`) | `dc.ledger.reportedConstCycles` |
| `:3206` | `instUndet` | `readonly boolean[]`：最近一次 `instantiateSig` 未定槽掩码 | `instantiateSig` (`:3345` 经 `effect`) | `memberCallSig`、`sigOf`、`probeGuard`、`noteGenericFnValue`、`checkRulesAt` | `dc.ledger.instUndet` |
| `:2953` | `ctx` | `FnCtx`：当前函数/闭包/契约/围栏上下文 | `checkRulesAt` (`:8554,:8578`)、`stmtCheck` (`:9337,:9338`)、`visitFn` (`:9488,:9508`)、`<main:9422,:9558,:9798,:9800>` | 44 个函数/块读取 `ret`、`typeParams`、`typeParamSets`、`constParams`、`fences` 等 | `dc.state.ctx` |
| `:2327` | `activeCandidateSets` | `ReadonlyMap<string, CandSet>`：当前活跃候选类型集 | `walkTypes` (`:2818,:2843`)、`checkRulesAt` (`:8562,:8579`)、`visitFn` (`:9497,:9509`) | `satisfiesTrait`、`implBoundFailures`、`walkTypes`、`checkRulesAt`、`visitFn` | `dc.state.activeCandidateSets`（注：与 `ctx.typeParamSets` 在 `:9549` `StructDecl` 不变式处有既有不对称，为保零差异原样独立保留） |
| `:4806` | `settleCover` | `Set<object> \| null`：`inSettleExtent` 动态范围内已去糖节点集（`D107`） | `inSettleExtent` (`:4809,:4810` `try/finally`) | `inSettleExtent` (`:4808`)、`settleOptChains` (`:4814`) | `dc.state.settleCover` |
| `:7088` | `pendingUnprovable` | `{ msg, span }[] \| null`：单趟 `check` 挂起的 `E0348` 队列（`D17`） | `check` (`:8869,:8873` `try/finally`) | `reportUnprovable` (`:7084`)、`check` (`:8867`) | `dc.state.pendingUnprovable` |
| `:7723` | `newStackOperand` | `Expr \| null`：`new stack` 直接操作数动态标记 | `checkRulesAt` (`:8535,:8544`) | `probeGuard` (`:5014,:5023`)、`checkRulesAt` (`:8303,:8533`) | `dc.state.newStackOperand` |
| `:6808` | `lastGatedOwner` | `string`：`probeRef` 最近一次命中的延迟域归属切片标签 | `gatedBy` (`:6809`) | `unresolvedHost` (`:4386`)、`reportUnprovable` (`:7046`) | `dc.state.lastGatedOwner` |
| `:1852` | `constValCache` | `Map<string, ConstVal \| null>`：CTFE 常量声明求值缓存 | `evalConstDeclByKey` (`:1873`) | `evalConstDeclByKey` (`:1860`) | `dc.cache.constValCache` |
| `:4977` | `probeAll` | `Expr[] \| null`：`probeInvariantCheck` 自检用的全文件表达式缓存 | `probeExprs` (`:4991`) | `probeExprs` (`:4979`) | `dc.cache.probeAll` |

#### 第 III 组：提升为所属模块顶层的编译期只读常量（13 项，不进 `DeclCheckCtx`）

全部声明加显式 `ReadonlySet` / `ReadonlyMap` / `Readonly` 类型标注，运行期零改写，通过 `state_scan.ts` 的 `declaredReadonly` 规则（`compiler/tools/state_scan.ts:84`–`:101`）：

| 位置（`decl_check.ts`） | 常量名 | 读者 | 拆分后归属（顶层只读常量） |
| :--- | :--- | :--- | :--- |
| `:1784`–`:1786` | `DISCRETE_CONST_SCALARS` | `walkTypes` (`:2726`) | `decl_check/bounds.ts`（补 `: ReadonlySet<string>`） |
| `:2505` | `INT_SET` | `stmtCheck` (`:9167,:9168,:9209,:9242`) | `decl_check/check.ts`（已是 `: CandSet` = `ReadonlyMap`） |
| `:4053` | `NULL_ARG_FIX` | `leafCompat` (`:7411`)、`checkArgs` (`:7766`) | `decl_check/codes.ts`（`string` 字面量常量） |
| `:4068`–`:4071` | `BUILTIN_HOSTS` | `checkMethodOrAssocCall`、`checkFieldAccess`、`hostVisible`、`typeNameCallee`、`unaryOp`、`checkRulesAt`、`stmtCheck` | `decl_check/type_utils.ts`（补 `: ReadonlySet<string>`） |
| `:6052`–`:6056` | `WIDEN` | `compatCo` (`:6340`) | `decl_check/compat.ts`（已是 `Readonly<Record<...>>`） |
| `:6077` | `FORBIDDEN_HEADS` | `litOpenName` (`:6656`) | `decl_check/literals.ts`（已是 `ReadonlySet<string>`） |
| `:6078` | `STR_NAMES` | `mayBeIterable`、`elemOf`、`resolveTypeName`、`compatCo`、`isScalarLike`、`literalCompatCo` | `decl_check/type_utils.ts`（已是 `ReadonlySet<string>`） |
| `:6080` | `SPECIAL_NAMES` | `resolveTypeName` (`:6093`) | `decl_check/context.ts`（已是 `ReadonlySet<string>`） |
| `:6083` | `GENERIC_NOMINAL_BUILTINS` | `resolveTypeName` (`:6093`) | `decl_check/context.ts`（已是 `ReadonlySet<string>`） |
| `:6734` | `DEFERRED_CTORS` | `deferredOwnerIn` (`:6813`)、`probeRef` (`:6855`) | `decl_check/context.ts`（补 `: ReadonlySet<string>`） |
| `:6993` | `NUMERIC_WANTS` | `reportUnprovable` (`:7055`)、`checkBinaryCompat` (`:7588,:7605`) | `decl_check/type_utils.ts`（已是 `ReadonlySet<string>`） |
| `:7169` | `CMP_OPS` | `opCallOf` (`:7212,:7219`) | `decl_check/operators.ts`（已是 `ReadonlySet<string>`） |
| `:7570` | `BIN_ARITH` | `checkBinaryCompat` (`:7579`) | `decl_check/check.ts`（已是 `ReadonlySet<string>`） |

#### 第 III′ 组：文件顶层只读容器（附录 A `m3`，9 项要补标注，不进 `DeclCheckCtx`；`FIX` 在第 1 段实测已是 `as const satisfies Record<string, string>`，不用补，见下）

§2.1 的审计脚本按启发式只收了 3 项顶层状态，下列顶层容器没进 54 项清单。验收线已核实前 9 项全文没有任何改写，`SYNTH_ERROR_METHODS` 由编码方补查；`0caf49ce` 上 10 项的改写命中（`.add` / `.set` / `.delete` / `.push` / 下标赋值 / 属性赋值）均为 0。下表 9 项在 `0caf49ce` 的类型标注都不是 `Readonly*`（附录 A `m3` 把 `FIX` 也算进来，第 1 段搬迁时发现它早已是 `as const satisfies Record<string, string>`，所以只补这 9 项）（`NONCONSTRUCTIBLE_HEADS`、`NO_NULLABLE_INNER` 已是 `ReadonlySet<string>`，不在此列）。搬到新模块时 FC-3 要求补标注，**补标注不得改变推断出的键类型**：

| 位置（`decl_check.ts`） | 常量名 | 现行标注 | 拆分后归属 | 搬迁时补的标注 |
| :--- | :--- | :--- | :--- | :--- |
| `:227` | `SYNTH_ERROR_METHODS` | 无（数组） | `decl_check/type_utils.ts` | `readonly string[]` |
| `:229` | `INT_BYTES` | `Record<string, number>` | `decl_check/type_utils.ts` | `Readonly<Record<string, number>>` |
| `:233` | `INT_RANGES` | `Record<string, [bigint, bigint]>` | `decl_check/type_utils.ts` | `Readonly<Record<string, readonly [bigint, bigint]>>`（若影响取值处类型，退回 `Readonly<Record<string, [bigint, bigint]>>`） |
| `:240` | `FLOATS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |
| `:241` | `SCALARS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |
| `:242` | `TYPE_KINDS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |
| `:245` | `EXPR_KINDS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |
| `:253` | `ALLOWED_OPERATORS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |
| `:256` | `BINARY_ARITH_BIT_OPS` | 无（`new Set`） | `decl_check/type_utils.ts` | `ReadonlySet<string>` |

另有 `OPAQUE_SPAN`、`OPAQUE`、`I64`、`ISIZE`、`USIZE`、`U64`、`BOOL`（`:1325`–`:1335`，共享的 `TypeExpr` / `SourceSpan` 对象值，不是容器；一并搬进 `type_utils.ts`，保持原样，不加标注）和 `normHead`（`:952`，函数值，随 `impl_pat.ts`）。

#### 第 IV 组：收敛为单函数形参或函数内局部变量的非跨模块项（9 项，不进 `DeclCheckCtx`）

| 位置（`decl_check.ts`） | 原绑定名 | 读写范围 | 拆分后处理 |
| :--- | :--- | :--- | :--- |
| `:1591` | `fileStem` (param) | 仅 `<main:2262-2270>` 判 `E0501` 读取 | 直接作形参传给 `decl_rules.ts` 的 `checkModulePairing(dc, fileStem)` |
| `:1596` | `pkgLabels` (param) | 仅 `:1606` `buildIndex([file, ...blueprints], pkgLabels)` 读取 | 直接作形参传给 `createDeclCheckCtx(..., pkgLabels)`，用完不驻留 |
| `:2273` | `generics` | 仅 `<main:2274-2291>` 写入、`walkTypes` (`:2803`) 读取（两者紧邻，中间无其他执行语句） | `decl_check/bounds.ts` 的入口函数 `checkErrorDeclsAndTypeTree(dc)` 内部局部变量 |
| `:2697` | `seen` | 仅 `walkTypes` (`:2705,:2706`) 读写 | `decl_check/bounds.ts` 的 `walkTypes` 内部局部变量 |
| `:6147` | `normalize` | `const normalize = normalizeTy` 函数别名（4 处调用） | 删除冗余别名，4 处直接调用 `normalizeTy(dc, ...)` |
| `:9529` | `seenOperators` | 仅 `<main:9533-9804>` 传给 `validateOperatorMethod` 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9530` | `seenTraitImpls` | 仅 `<main:9533-9804>` (`:9607,:9610`) 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9531` | `seenEqSources` | 仅 `<main:9533-9804>` (`:9616,:9619,:9730,:9733`) 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9823` | `undetSeen` | 仅 `reportUndet` (`:9827,:9828`) 读写 | `decl_check/decl_rules.ts` 的 `settleModuleChecks(dc)` 内部局部变量 |

### 2.4 效应关口函数与初始化挂接点（9 个关口 + 1 处挂接）

所有对 AST 节点语义字段（`ty` / `coerce` / `inst` / `ext` / `?.` 原地去糖）与 `dc.ledger` 的写入，继续严格收敛在以下关口函数中（全部接收 `dc: DeclCheckCtx`）：
- `decl_check/context.ts`：`effect` (`:1619`，唯一读取 `probing()` 屏蔽探阶段副作用的出口)、`diag` (`:1623`)、`putCallInst` (`:1686`)、`putCtorInst` (`:1690`)、`noteCall` (`:1694`)、`noteCtor` (`:1723`)、`gatedBy` (`:6809`)、`commitExtOpaque` (`:7023`)；
- `decl_check/ctfe.ts`：`commitTy` (`:4918`)，以及 `initCtfe(dc)` 内对 `dc.in.idx.typeQueryContext.evalConstInt` 的一次性挂接 (`:2194`–`:2197`)。

---

## 3. 模块划分与依赖拓扑

### 3.1 强连通分量（SCC）实测结论：为什么 `synth` 与 `check` 天然单向无环

对 `checkDeclRules` 内全部 **213 个内部函数**构建调用有向图并跑 Tarjan 强连通分量算法，全文件共 178 个 SCC，其中节点数 `> 1` 的非平凡互递归环**只有 8 个**（v1 在 `e97a8c34` 上是 210 个函数、176 个 SCC、7 个环；用附录 B.4 的脚本在 `e97a8c34` 上重跑，210 / 176 / 7 与各环大小 2、5、2、2、2、19、9 逐项复现。新基准多出的第 8 个环是 P-27 的 `showType` ↔ `showElem`）：

1. **CTFE 环（2 函数，同属 `ctfe.ts`）：** `evalConstDeclByKey (:1855)` ↔ `evalConstVal (:1877)`。
2. **Trait 约束与候选集环（5 函数，同属 `bounds.ts`）：** `satisfiesTrait (:2329)` ↔ `computeCandidateSet (:2507)` ↔ `implBoundFailures (:2617)` ↔ `implBoundsOk (:2645)` ↔ `traitImplFor (:2653)`。
3. **类型相等环（2 函数，同属 `compat.ts`）：** `typeSame (:6383)` ↔ `dynTraitSame (:6472)`。
4. **类型兼容环（2 函数，同属 `compat.ts`）：** `compat (:6162)` ↔ `compatCo (:6171)`。
5. **用户算符候选环（2 函数，同属 `operators.ts`）：** `opCallOf (:7186)` ↔ `candOk (:7231)`。
6. **自底向上定型与调用签名环（19 函数，分属 `call_sig.ts ↔ synth.ts`）：** `sigOf (:3461)`、`bindCondEnv (:4564)`、`catchBinderTy (:4579)`、`armScopeEnv (:4587)`、`closureBodyEnv (:4600)`、`blockTailEnv (:4614)`、`shellArmEnv (:4630)`、`classifyOptChain (:4776)`、`rewriteOptChain (:4781)`、`settleOptChains (:4812)`、`synth (:4835)`、`synthSettled (:4838)`、`synthShell (:5042)`、`synthRaw (:5097)`、`bindCond (:5712)`、`matchExhaustive (:5926)`、`exprDiverges (:5974)`、`diverges (:5993)`、`blockDiverges (:6005)`。
7. **自顶向下双向核对与语句环（9 函数，同属 `check.ts`）：** `checkIndexExpr (:7669)`、`checkRules (:7740)`、`checkArgs (:7752)`、`checkRulesAt (:7774)`、`checkShellRules (:8734)`、`blockLits (:8843)`、`check (:8862)`、`checkNode (:8896)`、`stmtCheck (:8937)`。
8. **类型显示环（2 函数，同属 `ctfe.ts`，新基准新增）：** `showType (:6538)` ↔ `showElem (:6534)`（P-27 `NS-7`：元素可空加括号）。

**关键实测事实：**
- **`synth`（SCC 6）到 `check`（SCC 7）之间没有任何调用边！** `synthShell` 只调用下层的 `compat`（`:5069,:5090`）与同层的 `blockDiverges`（`:5077`），从不回调 `check`、`checkRulesAt` 或 `stmtCheck`；而 `check` / `checkRulesAt` / `stmtCheck` 单向调用 `synth` / `probeType`。因此 **`synth.ts` 与 `check.ts` 天然分层、单向无环**。
- **`instantiateSig` / `memberCallSig` / `opCallOf`（`operators.ts`）也不调用 `synth` 或 `check`！** `memberCallSig` 的 `argTys` 已是惰性闭包 `() => readonly (TypeExpr | null)[]`（`:3394`），因此 `operators.ts` 完整落在 `call_sig.ts` 与 `synth.ts` 之下，无任何循环依赖。

### 3.2 模块总览表（18 个子模块 + 1 个入口文件）

所有新子模块统一放在 `compiler/src/verify/decl_check/` 目录下，入口保留在 `compiler/src/verify/decl_check.ts`。“原代码行数”为搬入定义在 `0caf49ce` 中的行数合计（按 §3.3 逐项在 AST 上取 `起止行`，含 `<main:…>` 执行块，不含拆分后新增的 `import`/`export` 头与 `createDeclCheckCtx` 工厂；v1 用同一口径在 `e97a8c34` 上重算，除 `context.ts`、`ctfe.ts`、`bounds.ts`、`decl_rules.ts` 四处差 2～44 行（v1 把承接的共享绑定声明行与相邻空行一并计入）外逐项相同；本表改按脚本口径，实际文件行数见 §6 目标值）：

| 层序 | 模块路径（相对 `compiler/src/verify/`） | 原代码行数 | 核心职责与覆盖诊断码 | 写 `dc` 字段 | 读 `dc` 字段 | 对外导出摘要 |
| ---: | :--- | ---: | :--- | :--- | :--- | :--- |
| 1 | `decl_check/codes.ts` | 125 | 60 个顶层诊断码常量（含 P-28 新增的 `W0305`）、封闭修复建议表 `FIX` / `FixCode`、`NULL_ARG_FIX` | 无 | 无 | `E0106`..`W0305`、`FIX`、`FixCode`、`NULL_ARG_FIX`（仅供同目录子模块导入） |
| 2 | `decl_check/type_utils.ts` | 450 | 纯类型工具、标量/内建常量集、静态别名展开 `expandAliasWithMap`、`substSelf`、`nestedRefAfterSubst`、`coreToTypeExpr`、`CandSet`、`intLitValue`、`keyOf` | 无 | 无 | **`expandAliasWithMap`**（供 `gen.ts` 及内部）、`substSelf`、`nestedRefAfterSubst`、`keyOf`、`CandSet` 等 |
| 3 | `decl_check/impl_pat.ts` | 285 | P-24 `impl` 实体与目标模式 `ImplPat`、`patOfType`、`matchPat`、`unifyPat`、`serPat`、`implIdOf`、`recvBucketOf` | 无 | 无 | **`ImplPat`、`ImplPatArg`、`patOfType`、`serPat`**（供 `gen.ts` 及内部）、`ImplEntity`、`ImplProvider`、`matchPat`、`unifyPat`、`implIdOf` 等 |
| 4 | `decl_check/decl_index.ts` | 549 | 声明索引 `DeclIndex`、`buildIndex`、唯一提供者选择 `pickProvider`、`implInstOf`、`traitImplMatch`、`inherentProviderFor`、`dropProviderFor`、`explicitEqFor` | 无 | 无 | `DeclIndex`、`VariantInfo`、`buildIndex`、`pickProvider`、`implInstOf`、`traitImplMatch`、`inherentProviderFor`、`dropProviderFor`、`explicitEqFor`（附录 A `m1`：原拟名 `index.ts` 易被当成目录聚合出口，改名） |
| 5 | `decl_check/context.ts` | 301 | `DeclCheckCtx` 四分组定义与工厂 `createDeclCheckCtx`；单一效应出口 `effect`/`diag`/`noteCall`/`noteCtor`；模块限定路径（`D48`）与类型名可见性基础查询 | 构造期初始化；关口写 `ledger.out`、`ledger.callInst`、`ledger.ctorInst`、`state.lastGatedOwner` | `in.*`、`ledger.callInst/ctorInst/out`、`state.ctx` | `DeclCheckCtx`、`FnCtx`、`Fence`、`createDeclCheckCtx`、`effect`、`diag`、`noteCall`、`noteCtor`、`uOf`、`declTy`、`expandTypeAlias`、`hostNameOf`、`knownName` 等 |
| 6 | `decl_check/ctfe.ts` | 656 | 别名循环（`E0342`/`E0343`）、CTFE 常量求值与常量声明校验（`E0342`/`E0344`）、数组长度求值、唯一规范化入口 `normalizeTy`、占位类型操作、`commitTy`、`showType`、`showElem`（P-27，新基准新增） | `cache.constValCache`、`ledger.reportedConstCycles`（经 `effect`）、一次性挂接 `idx.typeQueryContext.evalConstInt` | `cache.constValCache`、`in.file/idx/predIx`、`ledger.reportedConstCycles`、`state.ctx` | `checkAliasCycles`、`initCtfe`、`checkConstDecls`、`evalConstVal`、`evalConstDeclByKey`、`evalArrayLenExpr`、`normalizeTy`、`commitTy`、`showType`、`tyHasOpaque`、`stripOpaque`、`fillOpaque` 等 |
| 7 | `decl_check/bounds.ts` | 761 | 泛型约束与候选类型集（`satisfiesTrait`、`computeCandidateSet`、`implBoundFailures`）、类型树良构 `walkTypes`（`E0304`/`E0305`/`E0340`/`E0343`/`E0515`）、擦除叶子 `checkErasureLeaf`（`E0203`/`E0335`/`E0512`）、错误声明载荷 `checkErrorDecl`（`E0217`/`E0218`） | `state.activeCandidateSets` | `in.file/idx/predIx`、`state.activeCandidateSets/ctx` | `checkErrorDeclsAndTypeTree`、`checkErrorDecl`、`extractBounds`、`extractCandidateSets`、`extractConstParams`、`satisfiesTrait`、`satisfiesOrd`、`satisfiesCandidateSet`、`implBoundFailures`、`checkErasureLeaf`、`findTraitBoundMethod`、`findTraitBoundOperator`、`hasUnresolvedTraitBound`、`substCand` |
| 8 | `decl_check/literals.ts` | 220 | 字面量家族、数值范围与浮点精度（`E0312`/`E0313`）、目标兼容 `literalCompat`、纯字面量判定与自然型 `literalOnly`/`literalValued`/`literalNaturalType`/`literalTyOf` | 无 | `in.anyTypeParamNames`、`state.ctx` | `literalFamily`、`literalCompat`、`literalCompatCo`、`litRangeCheck`、`negLitRangeCheck`、`badLitCandidate`、`inferLiteralTargetType`、`literalTyOf`、`literalOnly`、`literalValued`、`literalNaturalType`、`scalarLiteralOnly` |
| 9 | `decl_check/compat.ts` | 395 | 类型兼容与相等（`compat`/`compatCo`/`typeSame`）、隐式脱壳拦截 `reportHeapUnbox`（`E0216`）、显式顶层解引用的唯一判定 `derefOf`（P-28，`E0345`，新基准新增）、错误通道核对 `checkErrorChannel`、`noteCompat`、`valueOperand`（`E0345`） | 无（写 `coerce` 经 `effect`） | `in.idx`、`state.ctx` | `compat`、`compatCo`、`typeSame`、`noteCompat`、`reportHeapUnbox`、`derefOf`、`valueOperand`、`checkErrorChannel`、`nullableRetOf`、`raiseSourceNames` |
| 10 | `decl_check/operators.ts` | 459 | 泛型签名合一与实例化（`unifyForParam`、`instantiateSig`、`memberCallSig`、`boundMemberSig`）、算符形态校验 `validateOperatorMethod`（`E0112`/`E0317`）、唯一算符解析入口 `opCallOf` / `candOk` / `unaryOp` | `ledger.instUndet`（经 `effect`） | `in.idx/predIx`、`ledger.instUndet`、`state.ctx` | `unifyForParam`、`instantiateSig`、`memberCallSig`、`boundMemberSig`、`opCallOf`、`candOk`、`unaryOp`、`missingOpMsg`、`validateOperatorMethod` |
| 11 | `decl_check/call_sig.ts` | 855 | 六路调用与成员签名推导 `sigOf`、关联函数消歧记账（`E0518`）、左值与位置调用类型 `lvalueType`/`placeCallType`、`iterCallInfo`、`memberTyOf`、`genericArityOf`、`nullArgTypeParamHint` | `ledger.assocAmbig`、`ledger.assocOverlap`（均经 `effect`） | `in.idx`、`ledger.assocAmbig/instUndet`、`state.ctx` | `sigOf`、`genericArityOf`、`nullArgTypeParamHint`、`placeCallType`、`lvalueType`、`iterCallInfo`、`containsIterCall`、`memberTyOf`、`elemOf`、`mayBeIterable`、`userCallee`、`typeNameCallee` 等 |
| 12 | `decl_check/synth.ts` | 688 | `?.` 入口去糖 `settleOptChains`（`D96`/`D107`）、自底向上定型 `synth`/`synthShell`/`synthRaw`、无副作用探测 `probeType`、审计槽 `tyWriteAudit`、壳臂作用域唯一入口 `shellArmEnv`、发散与返回出口 `exprDiverges`/`checkReturnExits`（`E0336`） | `state.settleCover`（`try/finally`；写 `ty` 经 `effect`） | `in.declRefs/idx`、`state.ctx/settleCover` | **`tyWriteAudit`**（供 `tools/ty_audit.ts`）、`synth`、`probeType`、`inSettleExtent`、`settleOptChains`、`assertSettled`、`commitValueTy`、`shellArmEnv`、`closureBodyEnv`、`bindCond`、`bindPattern`、`catchBinderTy`、`blockDiverges`、`checkReturnExits` |
| 13 | `decl_check/unprovable.ts` | 257 | 失败关闭收口 `reportUnprovable` / `probeRef` / `unresolvedHost`（`E0348` 与外部不透明 `<ext_opaque>`）、泛型函数作值 `noteGenericFnValue`、`assertProvableOperand`、`fillExtOpaque`、`commitDiscardedTy`（附录 A `m2`：成员访问与探阶段基础设施拆出，本文件只留“不可证即报”这一族） | `ledger.gatedPending`（经 `effect`） | `in.*`、`ledger.gatedPending/assocAmbig/out`、`state.pendingUnprovable/lastGatedOwner` | `reportUnprovable`、`fillExtOpaque`、`commitDiscardedTy`、`assertProvableOperand`、`noteGenericFnValue`、`unresolvedHost`、`probeRef` |
| 14 | `decl_check/probe_guard.ts` | 54 | 探阶段纯性自检基础设施（附录 A `m2`）：`probeInvariantCheck` 开关、`probeExprs` 全文件 `Expr` 缓存、`probeGuard`（对 `dc.ledger` 全部 9 项与 `dc.state.newStackOperand` 的零效应断言）、`probeSelfCheck` | `cache.probeAll` | `ledger.*`（`probeGuard` 监控全部 9 项）、`state.newStackOperand`、`in.file` | **`probeInvariantCheck`**（供 `typed_core_tests.ts`）、`probeGuard`、`probeSelfCheck` |
| 15 | `decl_check/member_access.ts` | 261 | 成员与字段存在性检查 `checkMethodOrAssocCall` / `checkFieldAccess`（`E0339` / `E0343`，附录 A `m2`：自 `unprovable.ts` 拆出，只单向依赖 `unprovable.ts` 的 `unresolvedHost`） | 无（写 `ty` / `coerce` 经 `effect`） | `in.*`、`state.ctx` | `checkMethodOrAssocCall`、`checkFieldAccess` |
| 16 | `decl_check/patterns.ts` | 424 | 模式语法与形状 `checkPattern`/`isRefutable`/`checkPatternShape`（`E0319`/`E0320`）、`match` 穷尽性 `checkExhaustive`（`E0337`）、构造核查 `checkConstruct` 与名义可见性 `isNominal`（`E0311`/`E0314`/`E0315`/`E0352`） | 无 | `in.idx/importPathSegs/importedNames/predIx`、`state.ctx` | `checkPattern`、`isRefutable`、`checkPatternShape`、`checkExhaustive`、`checkConstruct`、`isNominal` |
| 17 | `decl_check/check.ts` | 1,906 | 自顶向下双向核对 `check`/`checkNode`/`checkShellRules`、丢弃型 `*e` 警告 `warnDiscardedDeref`（P-28 `W0305`，新基准新增）、逐节点规则 `checkRules`/`checkRulesAt`、叶子兼容 `leafCompat`、二元与下标核对、语句核对 `stmtCheck`/`blockLits`、只读 guard 形参模式 `checkGuardParamModes` | `ledger.typeIdEntries`（经 `effect`）、`state.activeCandidateSets/ctx/newStackOperand/pendingUnprovable` | `in.fnTypeidParams/idx/importPathSegs/importedNames/predIx`、`ledger.instUndet/out`、`state.*` | `check`、`blockLits`、`checkGuardParamModes` |
| 18 | `decl_check/decl_rules.ts` | 643 | 顶层与声明级检查：`E0501` 模块配对、`visitFn`、`checkFieldDefault`、`ImplDecl` 孤儿/重叠/`drop`/`Eq` 规则（`E0513`/`E0516`/`E0517`/`E0228`/`E0317`）、`StaticDecl`（`E0704`/`E0713`）、Trait 契约蕴含核对 `checkTraitImpl`（`E0507`/`E0508`/`E0511`）、模块末尾结算（`E0341`、`gatedPending`、未定泛型、`E0518`、泛型函数作值、内嵌常量表达式定型、`probeSelfCheck`） | `ledger.typeIdEntries`、`state.activeCandidateSets/ctx` | `in.file/idx/importedNames/moduleGated/predIx`、`ledger.*`、`state.activeCandidateSets/ctx` | `checkModulePairing`、`registerNominalTypeIds`、`checkTopDecls`、`settleModuleChecks` |
| 19 | `decl_check.ts`（入口） | 62 | 对外薄编排入口：`typedCore`、包级重叠检查 `checkPackageImplOverlap`（`E0317`）、模块声明与类型检查主编排 `checkDeclRules` | `typedCore.add(file)` | `in.file`、`ledger.out` | **`checkDeclRules`、`checkPackageImplOverlap`、`typedCore`** |

### 3.3 各模块搬入符号与现行起止行全集（100% 覆盖核验，未分配项 = 0）

以下每一项均经 AST 脚本在 `0caf49ce` 的 `compiler/src/verify/decl_check.ts` 上逐一定位核实（行号已按新基准更新；`unprovable.ts` 按附录 A `m2` 拆成三个文件，`index.ts` 按 `m1` 改名 `decl_index.ts`；新基准多出的 4 个符号单列在各模块条目末尾，标“（新基准新增）”）：

- **`decl_check/codes.ts`（63 项）：** `E0112`..`E0106` (`:95`–`:154`，共 60 个码常量，含新基准新增的 `W0305` (`:105`))、`FIX` (`:161`–`:223`)、`FixCode` (`:224`)、`NULL_ARG_FIX` (`:4053`)。
- **`decl_check/type_utils.ts`（52 项）：** `SYNTH_ERROR_METHODS` (`:227`)、`INT_BYTES` (`:229`–`:232`)、`INT_RANGES` (`:233`–`:239`)、`FLOATS` (`:240`)、`SCALARS` (`:241`)、`TYPE_KINDS` (`:242`–`:244`)、`EXPR_KINDS` (`:245`–`:251`)、`ALLOWED_OPERATORS` (`:253`–`:255`)、`BINARY_ARITH_BIT_OPS` (`:256`–`:258`)、`builtinLacksBinaryOp` (`:267`–`:292`)、`expandAliasWithMap` (`:394`–`:452`)、`substTypeParamsStatic` (`:454`–`:510`)、`CandSet` (`:1207`)、`candHeads` (`:1208`–`:1210`)、`candTypes` (`:1212`–`:1214`)、`candHeadsOpt` (`:1215`–`:1217`)、`OPAQUE_SPAN` (`:1325`)、`siteOf` (`:1327`–`:1329`)、`OPAQUE` (`:1330`)、`I64` (`:1331`)、`ISIZE` (`:1332`)、`USIZE` (`:1333`)、`U64` (`:1334`)、`BOOL` (`:1335`)、`NONCONSTRUCTIBLE_HEADS` (`:1337`–`:1339`)、`substSelf` (`:1341`–`:1378`)、`containsTypeParam` (`:1380`–`:1385`)、`scalarOf` (`:1387`–`:1390`)、`lastSeg` (`:1392`–`:1394`)、`isRefCtor` (`:1396`–`:1398`)、`NO_NULLABLE_INNER` (`:1403`)、`nullableInner` (`:1404`–`:1406`)、`typeHeadName` (`:1407`–`:1421`)、`nestedRefAfterSubst` (`:1424`–`:1456`)、`coreToTypeExpr` (`:1459`–`:1497`)、`coreToTypeExprOpt` (`:1499`–`:1506`)、`intLitValue` (`:1510`–`:1513`)、`exactInFloat` (`:1514`–`:1519`)、`substTypeParams` (`:2324`–`:2325`)、`wrapBuiltinRet` (`:2978`–`:2991`)、`handleMethodSig` (`:2997`–`:3009`)、`substSelfOrName` (`:3097`–`:3115`)、`fullRet` (`:3128`–`:3135`)、`recvKeyOf` (`:3372`–`:3379`)、`BUILTIN_HOSTS` (`:4068`–`:4071`)、`nameTy` (`:4922`)、`placeKey` (`:5725`–`:5733`)、`STR_NAMES` (`:6078`)、`errorNamesOf` (`:6495`–`:6496`)、`isNeverTy` (`:6724`–`:6725`)、`NUMERIC_WANTS` (`:6993`)、`keyOf` (`:9934`–`:9941`)。
- **`decl_check/impl_pat.ts`（19 项）：** `ImplPatArg` (`:904`–`:907`)、`ImplPat` (`:908`–`:917`)、`ImplEntity` (`:919`–`:930`)、`ImplProvider` (`:932`–`:936`)、`patVarsOf` (`:940`–`:950`)、`normHead` (`:952`)、`constKeyOf` (`:954`–`:967`)、`KnownName` (`:970`)、`patOfType` (`:972`–`:1035`)、`patBucket` (`:1037`–`:1046`)、`serPat` (`:1048`–`:1061`)、`matchPat` (`:1064`–`:1132`)、`xa_lenOf` (`:1134`–`:1136`)、`unifyPat` (`:1139`–`:1179`)、`patEq` (`:1181`–`:1183`)、`implIdOf` (`:1185`–`:1187`)、`recvBucketOf` (`:1190`–`:1201`)、`OpResolution` (`:1220`–`:1226`)、`ProvKey` (`:1229`)。
- **`decl_check/decl_index.ts`（11 项）：** `VariantInfo` (`:296`–`:301`)、`DeclIndex` (`:302`–`:329`)、`mkBuiltinTrait` (`:331`–`:376`)、`mkRangeStruct` (`:378`–`:392`)、`buildIndex` (`:512`–`:897`)、`pickProvider` (`:1235`–`:1255`)、`implInstOf` (`:1261`–`:1271`)、`traitImplMatch` (`:1279`–`:1292`)、`inherentProviderFor` (`:1295`–`:1303`)、`dropProviderFor` (`:1306`–`:1315`)、`explicitEqFor` (`:1318`–`:1320`)。
- **`decl_check/context.ts`（工厂 + 39 个辅助函数/常量/接口）：** `Noted` (`:70`–`:74`)、`createDeclCheckCtx`（承接 §2.3 第 II 组全部 29 项绑定及导入名预扫 `:6755`–`:6769`、`scanTypeidParams` `:2900`–`:2924`）、`uOf` (`:1609`)、`declTy` (`:1611`–`:1612`)、`effect` (`:1619`–`:1622`)、`diag` (`:1623`–`:1629`)、`tyNoteKey` (`:1633`–`:1646`)、`notePrio` (`:1647`–`:1648`)、`notePh` (`:1651`–`:1654`)、`mergeArgs` (`:1656`–`:1684`)、`putCallInst` (`:1686`–`:1689`)、`putCtorInst` (`:1690`–`:1693`)、`noteCall` (`:1694`–`:1722`)、`noteCtor` (`:1723`–`:1734`)、`expandTypeAlias` (`:1736`–`:1737`)、`scalarOfResolved` (`:1739`–`:1740`)、`FnCtx` (`:2928`–`:2944`)、`Fence` (`:2950`–`:2952`)、`variantOf` (`:2959`–`:2970`)、`patHeadName` (`:2973`–`:2976`)、`resolveNominalHost` (`:3117`–`:3124`)、`okWant` (`:3367`–`:3370`)、`SPECIAL_NAMES` (`:6080`)、`GENERIC_NOMINAL_BUILTINS` (`:6083`)、`resolveTypeName` (`:6091`–`:6097`)、`isExternalType` (`:6102`–`:6105`)、`provablyDistinct` (`:6107`–`:6108`)、`knownName` (`:6109`)、`unkCat` (`:6112`–`:6113`)、`unknownTypeName` (`:6114`–`:6115`)、`DEFERRED_CTORS` (`:6734`)、`extSourceOf` (`:6744`–`:6754`)、`onResolvedModule` (`:6772`–`:6780`)、`modFnOf` (`:6782`–`:6785`)、`hostNameOf` (`:6792`–`:6799`)、`memberVisible` (`:6800`–`:6803`)、`hostVisible` (`:6804`–`:6806`)、`gatedBy` (`:6809`)、`deferredOwnerIn` (`:6811`–`:6825`)、`containsDeferredTy` (`:6826`)、`spanWithin` (`:6995`–`:6998`)、`errReportedAt` (`:7000`–`:7001`)、`extOpaqueTy` (`:7022`)、`commitExtOpaque` (`:7023`–`:7030`)。
- **`decl_check/ctfe.ts`（21 项，`:6147` 冗余别名删除）：** `checkAliasCycles` (`<main:1743-1772>`)、`ConstVal` (`:1775`–`:1782`)、`isValidConstType` (`:1788`–`:1798`)、`wrapConstInt` (`:1800`–`:1804`)、`fitConstInt` (`:1806`–`:1822`)、`evalBuiltinConst` (`:1824`–`:1850`)、`evalConstDeclByKey` (`:1855`–`:1875`)、`evalConstVal` (`:1877`–`:2192`)、`initCtfe` (`<main:2194-2197>`)、`verifyConstDecl` + `checkConstDecls` (`:2861`–`:2886`)、`evalArrayLenExpr` (`:4636`–`:4648`)、`lenValOf` (`:4651`–`:4657`)、`normalizeTy` (`:4665`–`:4708`)、`tyHasOpaque` (`:4854`–`:4872`)、`stripOpaque` (`:4875`–`:4887`)、`fillOpaque` (`:4893`–`:4912`)、`commitTy` (`:4918`–`:4921`)、`expandTargetAlias` (`:6118`–`:6146`)、`showType` (`:6538`–`:6575`)；`showElem` (`:6534`–`:6537`)（新基准新增，P-27 `NS-7`，与 `showType` 同属显示环）。
- **`decl_check/bounds.ts`（25 项）：** `DISCRETE_CONST_SCALARS` (`:1784`–`:1786`)、`erasureWant` (`:2200`–`:2209`)、`checkErasureLeaf` (`:2218`–`:2260`)、`checkErrorDeclsAndTypeTree`（承接 `generics` `:2273`、`<main:2274-2291>` 与 `:2858` `walkTypes(file)`）、`extractBounds` (`:2293`–`:2309`)、`extractConstParams` (`:2311`–`:2322`)、`satisfiesTrait` (`:2329`–`:2499`)、`satisfiesOrd` (`:2501`–`:2502`)、`computeCandidateSet` (`:2507`–`:2562`)、`extractCandidateSets` (`:2564`–`:2575`)、`candNorm` (`:2578`)、`mentionsOpaqueTy` (`:2579`–`:2580`)、`candHas` (`:2582`–`:2589`)、`satisfiesCandidateSet` (`:2590`–`:2605`)、`implBoundFailures` (`:2617`–`:2644`)、`implBoundsOk` (`:2645`–`:2650`)、`traitImplFor` (`:2653`–`:2658`)、`checkConstGenericArg` (`:2660`–`:2694`)、`walkTypes` (`:2698`–`:2857`，含局部 `seen` `:2697`)、`hasUnresolvedTraitBound` (`:3036`–`:3043`)、`findTraitBoundMethod` (`:3045`–`:3059`)、`findTraitBoundOperator` (`:3061`–`:3072`)、`substCand` (`:3078`–`:3095`)、`checkErrorDecl` (`:10181`–`:10281`)。
- **`decl_check/literals.ts`（15 项）：** `inferLiteralTargetType` (`:4073`–`:4082`)、`literalTyOf` (`:4936`–`:4951`)、`FORBIDDEN_HEADS` (`:6077`)、`literalFamily` (`:6577`–`:6586`)、`literalCompat` (`:6588`–`:6590`)、`litRangeCheck` (`:6606`–`:6623`)、`negLitRangeCheck` (`:6625`–`:6638`)、`litTargets` (`:6640`–`:6644`)、`badLitCandidate` (`:6646`–`:6654`)、`litOpenName` (`:6655`–`:6659`)、`literalCompatCo` (`:6660`–`:6722`)、`literalOnly` (`:6924`–`:6935`)、`literalValued` (`:6937`–`:6951`)、`literalNaturalType` (`:6953`–`:6981`)、`scalarLiteralOnly` (`:6983`–`:6992`)。
- **`decl_check/compat.ts`（19 项）：** `WIDEN` (`:6052`–`:6056`)、`normScalar` (`:6075`)、`heapUnboxSite` (`:6154`–`:6160`)、`compat` (`:6162`–`:6164`)、`compatCo` (`:6171`–`:6351`)、`typeArgCompat` (`:6353`–`:6370`)、`fnModesMatch` (`:6375`–`:6379`)、`typeSame` (`:6383`–`:6467`)、`dynTraitSame` (`:6472`–`:6477`)、`errorSpecSame` (`:6479`–`:6488`)、`nullableRetOf` (`:6490`–`:6493`)、`errorChannelRejects` (`:6502`–`:6506`)、`checkErrorChannel` (`:6513`–`:6522`)、`raiseSourceNames` (`:6524`–`:6529`)、`isScalarLike` (`:6530`–`:6532`)、`noteCompat` (`:7099`–`:7110`)、`reportHeapUnbox` (`:7112`–`:7116`)、`valueOperand` (`:7124`–`:7130`)；`derefOf` (`:7137`–`:7158`)（新基准新增，P-28：显式顶层解引用的唯一判定，调用方为 `synthRaw`、`lvalueType`、`checkRulesAt`、赋值目标路径段）。
- **`decl_check/operators.ts`（12 项）：** `unifyForParam` (`:3144`–`:3200`)、`instantiateSig` (`:3211`–`:3347`)、`memberCallSig` (`:3388`–`:3453`)、`boundMemberSig` (`:3456`–`:3459`)、`CMP_OPS` (`:7169`)、`providerShapeBad` (`:7172`–`:7178`)、`opCallOf` (`:7186`–`:7225`)、`candOk` (`:7231`–`:7246`)、`missingOpMsg` (`:7249`–`:7252`)、`unaryOp` (`:7258`–`:7280`)、`operatorShapeError` (`:9353`–`:9405`)、`validateOperatorMethod` (`:9407`–`:9457`)。
- **`decl_check/call_sig.ts`（20 项）：** `memCallKind` (`:3011`–`:3034`)、`fnTypeOfBinding` (`:3136`–`:3141`)、`errorSynthMethod` (`:3353`–`:3360`)、`sigOf` (`:3461`–`:3965`)、`genericArityOf` (`:3968`–`:4007`)、`errorCmpHint` (`:4014`–`:4025`)、`calleeDeclOf` (`:4031`–`:4046`)、`nullArgTypeParamHint` (`:4054`–`:4065`)、`isTraitValueMethodAllowed` (`:4084`–`:4089`)、`candidateSupportsMethod` (`:4095`–`:4098`)、`candConstDecl` (`:4100`–`:4106`)、`placeCallType` (`:4400`–`:4429`)、`lvalueType` (`:4430`–`:4475`)、`mayBeIterable` (`:4479`–`:4499`)、`elemOf` (`:4500`–`:4513`)、`iterCallInfo` (`:4517`–`:4542`)、`containsIterCall` (`:4546`–`:4561`)、`memberTyOf` (`:4711`–`:4752`)、`typeNameCallee` (`:7012`–`:7016`)、`userCallee` (`:7652`–`:7666`)。
- **`decl_check/synth.ts`（28 项）：** `tyWriteAudit` (`:85`)、`bindCondEnv` (`:4564`–`:4568`)、`bindPatternEnv` (`:4570`–`:4574`)、`catchBinderTy` (`:4579`–`:4585`)、`armScopeEnv` (`:4587`–`:4594`)、`closureBodyEnv` (`:4600`–`:4609`)、`blockTailEnv` (`:4614`–`:4627`)、`shellArmEnv` (`:4630`–`:4633`)、`classifyOptChain` (`:4776`–`:4780`)、`rewriteOptChain` (`:4781`–`:4790`)、`assertSettled` (`:4792`–`:4797`)、`bindsOwnScope` (`:4799`)、`inSettleExtent` (`:4807`–`:4811`)、`settleOptChains` (`:4812`–`:4833`)、`synth` (`:4835`–`:4837`)、`synthSettled` (`:4838`–`:4851`)、`commitValueTy` (`:4927`–`:4934`)、`probeType` (`:4959`–`:4966`)、`synthShell` (`:5042`–`:5094`)、`synthRaw` (`:5097`–`:5437`)、`bindPattern` (`:5522`–`:5576`)、`bindCond` (`:5712`–`:5723`)、`matchExhaustive` (`:5926`–`:5957`)、`loopHasBreak` (`:5960`–`:5973`)、`exprDiverges` (`:5974`–`:5992`)、`diverges` (`:5993`–`:6004`)、`blockDiverges` (`:6005`–`:6007`)、`checkReturnExits` (`:6008`–`:6018`)。
- **`decl_check/unprovable.ts`（7 项，附录 A `m2` 拆分后保留“不可证即报”一族）：** `unresolvedHost` (`:4377`–`:4389`)、`probeRef` (`:6827`–`:6921`)、`reportUnprovable` (`:7032`–`:7086`)、`noteGenericFnValue` (`:7493`–`:7536`)、`assertProvableOperand` (`:7540`–`:7568`)、`fillExtOpaque` (`:7728`–`:7735`)、`commitDiscardedTy` (`:8830`–`:8842`)。
- **`decl_check/probe_guard.ts`（4 项，附录 A `m2` 拆出的探阶段基础设施）：** `probeInvariantCheck` (`:91`)、`probeExprs` (`:4978`–`:4993`)、`probeGuard` (`:4995`–`:5027`)、`probeSelfCheck` (`:5029`–`:5032`)。
- **`decl_check/member_access.ts`（2 项，附录 A `m2` 拆出的成员访问判定）：** `checkMethodOrAssocCall` (`:4109`–`:4272`)、`checkFieldAccess` (`:4275`–`:4371`)。
- **`decl_check/patterns.ts`（6 项）：** `checkPattern` (`:5440`–`:5507`)、`isRefutable` (`:5509`–`:5519`)、`checkPatternShape` (`:5579`–`:5709`)、`checkExhaustive` (`:5735`–`:5795`)、`checkConstruct` (`:5798`–`:5922`)、`isNominal` (`:6021`–`:6048`)。
- **`decl_check/check.ts`（18 项）：** `INT_SET` (`:2505`)、`fenceRootInfo` (`:7288`–`:7310`)、`leafCompat` (`:7311`–`:7490`)、`BIN_ARITH` (`:7570`)、`checkBinaryCompat` (`:7571`–`:7650`)、`checkIndexExpr` (`:7669`–`:7718`)、`checkRules` (`:7740`–`:7746`)、`checkArgs` (`:7752`–`:7772`)、`checkRulesAt` (`:7774`–`:8711`)、`unwrapCompat` (`:8717`–`:8726`)、`checkShellRules` (`:8734`–`:8824`)、`blockLits` (`:8843`–`:8855`)、`check` (`:8862`–`:8883`)、`compatOn` (`:8886`–`:8890`)、`checkNode` (`:8896`–`:8935`)、`stmtCheck` (`:8937`–`:9346`)、`checkGuardParamModes` (`:9463`–`:9471`)；`warnDiscardedDeref` (`:7163`–`:7167`)（新基准新增，P-28 `R1`：`W0305`，调用方为表达式语句、块尾丢弃值、匹配臂表达式三处）。
- **`decl_check/decl_rules.ts`（29 项 + 局部去重集）：** `checkModulePairing` (`<main:2262-2270>`)、`registerNominalTypeIds` (`<main:2889-2897>`)、`visitFn` (`:9473`–`:9510`)、`checkFieldDefault` (`:9514`–`:9527`)、`checkTopDecls` (`<main:9533-9804>`，含局部 `seenOperators`/`seenTraitImpls`/`seenEqSources` `:9529`–`:9531`)、`settleModuleChecks`（含 `:9806`–`:9812` `E0341`、`:9815`–`:9819` `gatedPending`、`reportUndet` `:9823`–`:9834`、`:9835`–`:9838` `E0518`、`<main:9841-9877>` 泛型函数作值、`<main:9882-9920>` 类型内嵌常量定型、`:9924` `probeSelfCheck`）、`bareTypeName` (`:9944`–`:9948`)、`isSelfType` (`:9954`–`:9960`)、`keyNorm` (`:9963`–`:9984`)、`sigKey` (`:9988`–`:9991`)、`sigCompat` (`:9994`–`:10017`)、`contractKeys` (`:10019`–`:10020`)、`conjuncts` (`:10023`–`:10025`)、`isTrueLit` (`:10028`)、`RelBound` (`:10032`)、`numLit` (`:10033`–`:10038`)、`relBound` (`:10039`–`:10056`)、`boundImplies` (`:10059`–`:10068`)、`clauseImplies` (`:10071`–`:10073`)、`singleImplies` (`:10074`–`:10079`)、`provablyNotImplies` (`:10082`–`:10085`)、`checkTraitImpl` (`:10097`–`:10179`)。
- **入口 `decl_check.ts`（3 项导出）：** `typedCore` (`:93`)、`checkPackageImplOverlap` (`:1528`–`:1586`)、`checkDeclRules` (`:1588`–`:9927` 的编排壳)。

### 3.4 模块间调用关系图与唯一互递归对说明

```mermaid
flowchart TD
  Entry["verify/decl_check.ts<br/>(checkDeclRules / checkPackageImplOverlap / typedCore)"]
  DeclRules["decl_check/decl_rules.ts<br/>(顶层声明 / visitFn / checkTraitImpl / 模块结算)"]
  Check["decl_check/check.ts<br/>(check / checkRulesAt / stmtCheck / leafCompat)"]
  Patterns["decl_check/patterns.ts<br/>(模式 / 穷尽性 E0337 / 构造 E0314-E0315)"]
  MemberAccess["decl_check/member_access.ts<br/>(checkMethodOrAssocCall / checkFieldAccess E0339)"]
  ProbeGuard["decl_check/probe_guard.ts<br/>(probeGuard / probeInvariantCheck / probeSelfCheck)"]
  Unprovable["decl_check/unprovable.ts<br/>(reportUnprovable E0348 / probeRef / noteGenericFnValue)"]
  Synth["decl_check/synth.ts<br/>(settleOptChains / synth / probeType / shellArmEnv)"]
  CallSig["decl_check/call_sig.ts<br/>(sigOf / lvalueType / iterCallInfo / memberTyOf)"]
  Operators["decl_check/operators.ts<br/>(instantiateSig / memberCallSig / opCallOf)"]
  Compat["decl_check/compat.ts<br/>(compat / compatCo / typeSame / E0216 / derefOf)"]
  Literals["decl_check/literals.ts<br/>(字面量范围 E0312-E0313 / literalCompat)"]
  Bounds["decl_check/bounds.ts<br/>(satisfiesTrait / CandSet / walkTypes / checkErrorDecl)"]
  Ctfe["decl_check/ctfe.ts<br/>(别名环 / CTFE / normalizeTy / commitTy / showType)"]
  Context["decl_check/context.ts<br/>(DeclCheckCtx / effect / diag / noteCall / 路径与名字查询)"]
  DeclIndex["decl_check/decl_index.ts<br/>(DeclIndex / buildIndex / pickProvider)"]
  ImplPat["decl_check/impl_pat.ts<br/>(ImplPat / patOfType / matchPat / unifyPat / serPat)"]
  TypeUtils["decl_check/type_utils.ts<br/>(expandAliasWithMap / substSelf / keyOf / 标量表)"]
  Codes["decl_check/codes.ts<br/>(诊断码常量 / FIX)"]

  ImplPat --> TypeUtils
  DeclIndex --> ImplPat
  Context --> Codes
  Context --> TypeUtils
  Ctfe --> Context
  Bounds --> Ctfe
  Bounds --> DeclIndex
  Literals --> Bounds
  Compat --> Ctfe
  Operators --> Bounds
  CallSig --> Operators
  CallSig --> Literals
  CallSig --> Compat
  Synth --> CallSig
  ProbeGuard --> Synth
  MemberAccess --> Unprovable
  Patterns --> Unprovable
  Check --> Patterns
  Check --> MemberAccess
  Check --> ProbeGuard
  DeclRules --> Check
  Entry --> DeclIndex
  Entry --> Codes
  CallSig -. "唯一上行边：sigOf / genericArityOf / calleeDeclOf / iterCallInfo / containsIterCall / userCallee → synth / shellArmEnv（函数声明提升）" .-> Synth
```

**为什么保留 `call_sig.ts ↔ synth.ts` 一对互递归，以及如何安全初始化：**
- **语义原因：** Jenny 中函数/方法调用结果类型依赖实参和接收者类型（`sigOf` 调 `synth`），而表达式类型又包含调用表达式本身（`synthRaw` 的 `CallExpr` 分支调 `sigOf`）；同时 `containsIterCall` 遍历壳臂作用域需读 `shellArmEnv`。这是语言语法树层面的固有互递归。若强行合并成一个文件会得到约 1,540 行（855 + 688）的混合文件；拆开后职责清晰（签名解析 vs 表达式定型）。（若用户倾向全图零循环，可取 §8 `R1` 选项 C 合为单文件）。
- **初始化零风险保证：** 在 ES Modules（Node 原生 TS 执行，本机 v26.12.1）中，`export function` 声明在模块图的 **Link（链接）阶段**即完成绑定提升，早于 **Evaluate（求值）阶段**。`call_sig.ts` 顶层无任何模块级状态或加载期函数调用，`synth.ts` 顶层仅有字面量常量 `{ cb: null }`（`tyWriteAudit`），两文件在模块加载阶段互不读取对方的任何值绑定，不存在 TDZ（暂时性死区）或初始化顺序风险。

---

## 4. 流水线逐阶段核对与导出符号单一定位（SOP §4.2 第 2 项）

### 4.1 导出符号全仓消费点实测

`decl_check.ts` 现行共有 **69 个 `export` 声明**（v1：68 个）：59 个诊断码常量（`:95`–`:153`，其中 `W0305` 在 `:105`，实测外部 **0 处**导入；v1 为 58 个）+ 10 个函数/类型/状态符号（与 v1 相同）。全仓 `import ... decl_check` 及这 10 个导出符号在 `decl_check.ts` 之外的全部命中原样输出如下：

```bash
git grep -n 'from .*decl_check' compiler/
```

```text
compiler/src/backend/js/gen.ts:52:import { checkDeclRules, expandAliasWithMap, patOfType, serPat, typedCore, type ImplPat, type ImplPatArg } from "../../verify/decl_check.ts";
compiler/src/sema/check.ts:20:import { checkDeclRules, checkPackageImplOverlap } from "../verify/decl_check.ts";
compiler/tests/core/typed_core_tests.ts:21:import { probeInvariantCheck } from "../../src/verify/decl_check.ts";
compiler/tests/sema/type_tests.ts:31:import { checkDeclRules } from "../../src/verify/decl_check.ts";
compiler/tools/ty_audit.ts:32:import { tyWriteAudit } from "../src/verify/decl_check.ts";
```

```bash
git grep -n -E '\b(checkDeclRules|checkPackageImplOverlap|expandAliasWithMap|patOfType|serPat|typedCore|ImplPat|ImplPatArg|probeInvariantCheck|tyWriteAudit)\b' \
  -- compiler/src compiler/tests compiler/tools ':!compiler/src/verify/decl_check.ts'
```

```text
compiler/src/backend/js/gen.ts:52:import { checkDeclRules, expandAliasWithMap, patOfType, serPat, typedCore, type ImplPat, type ImplPatArg } from "../../verify/decl_check.ts";
compiler/src/backend/js/gen.ts:141:  /** R8：结构性 impl 标识（`${trait}|${serPat(target)}`，与 decl_check implIdOf 同口径）——
compiler/src/backend/js/gen.ts:340:      if (!typedCore.has(inp.ast)) {
compiler/src/backend/js/gen.ts:344:          checkDeclRules(inp.ast, this.declsSeenBy(inp.ast, inputs.map((x) => x.ast), pkg), null, [], stamped.declRefs.get(inp.ast));
compiler/src/backend/js/gen.ts:474:          // R8：泛型别名也要登记——expandAliasWithMap 靠它展开 `AG<u8>`（sizeof/布局唯一真值）
compiler/src/backend/js/gen.ts:869:    const x = expandAliasWithMap(s, this.rawTypeAliases);
compiler/src/backend/js/gen.ts:1163:  /** impl 实体画像：目标模式经 patOfType 序列化（与 decl_check implIdOf 同口径）。
compiler/src/backend/js/gen.ts:1171:    const pat = patOfType(ownerT, tpSet, this.rawTypeAliases, (n) => this.knownImplHead(n));
compiler/src/backend/js/gen.ts:1173:    const id = `${trait}|${serPat(pat)}`;
compiler/src/backend/js/gen.ts:1189:  /** ImplPat → jrt RPat 的 JS 字面量；常量位可解析的直给值，不可判的转 never（fail-closed） */
compiler/src/backend/js/gen.ts:1190:  private rpatCode(p: ImplPat | ImplPatArg, span: SourceSpan): string {
compiler/src/sema/check.ts:20:import { checkDeclRules, checkPackageImplOverlap } from "../verify/decl_check.ts";
compiler/src/sema/check.ts:133:  const declDiags = checkDeclRules(core, allExternalDecls, fileStem, resolved.diagnostics, resolved.declRefs, pkgLabels);
compiler/src/sema/check.ts:163:    for (const files of byPkg.values()) pkgDiags.push(...checkPackageImplOverlap(files));
compiler/src/state_reset.ts:56:  { file: "verify/decl_check.ts", vars: ["typedCore"], kind: "exempt", reason: WEAK_BY_PER_CHECK_OBJECT },
compiler/tests/core/typed_core_tests.ts:21:import { probeInvariantCheck } from "../../src/verify/decl_check.ts";
compiler/tests/core/typed_core_tests.ts:266:test("S5b1-1：probeInvariantCheck——全文件 Expr 过探阶段后诊断/注解/记账/字段零变化", () => {
compiler/tests/core/typed_core_tests.ts:267:  probeInvariantCheck.on = true;
compiler/tests/core/typed_core_tests.ts:291:    probeInvariantCheck.on = false;
compiler/tests/core/typed_core_tests.ts:296:  probeInvariantCheck.on = true;
compiler/tests/core/typed_core_tests.ts:304:    probeInvariantCheck.on = false;
compiler/tests/sema/type_tests.ts:31:import { checkDeclRules } from "../../src/verify/decl_check.ts";
compiler/tests/sema/type_tests.ts:60:  checkDeclRules(core, [], null, resolved.diagnostics);
compiler/tools/ty_audit.ts:32:import { tyWriteAudit } from "../src/verify/decl_check.ts";
compiler/tools/ty_audit.ts:152:tyWriteAudit.cb = (e, prev, next) => {
```

### 4.2 导出符号单一定位与消费方改写表（禁 re-export）

严格执行交接单第 2 条约束（**旧文件不留 re-export 转发，同一符号不在两处各留一份**）：

| 原导出符号 | 拆分后唯一定义处 | 外部消费方改写方式 |
| :--- | :--- | :--- |
| `checkDeclRules`、`checkPackageImplOverlap`、`typedCore` | `compiler/src/verify/decl_check.ts` | `sema/check.ts:20`、`backend/js/gen.ts:52`、`tests/sema/type_tests.ts:31`、`src/state_reset.ts:56` 原路径保持有效，不改 |
| `expandAliasWithMap` | `compiler/src/verify/decl_check/type_utils.ts` | 第 1 段将 `backend/js/gen.ts:52` 拆出一行 `import { expandAliasWithMap } from "../../verify/decl_check/type_utils.ts";`；`decl_check.ts` 删除该符号且不转发 |
| `ImplPat`、`ImplPatArg`、`patOfType`、`serPat` | `compiler/src/verify/decl_check/impl_pat.ts` | 第 1 段将 `backend/js/gen.ts:52` 拆出一行 `import { patOfType, serPat, type ImplPat, type ImplPatArg } from "../../verify/decl_check/impl_pat.ts";`；`decl_check.ts` 删除且不转发 |
| `tyWriteAudit` | `compiler/src/verify/decl_check/synth.ts` | 第 4 段将 `compiler/tools/ty_audit.ts:32` 改为 `import { tyWriteAudit } from "../src/verify/decl_check/synth.ts";` |
| `probeInvariantCheck` | `compiler/src/verify/decl_check/probe_guard.ts`（附录 A `m2`） | 第 4 段将 `compiler/tests/core/typed_core_tests.ts:21` 改为 `import { probeInvariantCheck } from "../../src/verify/decl_check/probe_guard.ts";` |
| 59 个导出的诊断码常量 `E0112`..`W0305`（v1 为 58 个，`W0305` 为 P-28 新增） | `compiler/src/verify/decl_check/codes.ts` | 外部无消费方；仅 `verify/decl_check/*.ts` 内部导入，`decl_check.ts` 不再导出 |

### 4.3 编译器全链路逐阶段核对表（对照 [架构图纸](../../rules/compiler_architecture_guide.md) §1）

| 流水线阶段 | 与 `decl_check` 的数据契约 | 拆分是否改动外部契约 | 平行表 / 裸名表核查（[`lessons.md`](../../rules/lessons.md) 第 13 条） |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 (`check_file.ts`) | `decl_check` 在 `context.ts` 内调 `featureGate(file)` 取 `moduleGated` 事实 (`:7008`) | 否 | 无 |
| 2. Core 去糖与名字解析 (`core/lower.ts`, `resolve/resolver.ts`) | 输入已打好 `TypeName.declKey` 的 Core AST 及 `declRefs: ReadonlyMap<object, DeclRef>` | 否 | `decl_check` 只消费 `declRefs`（`context.ts`），不自建路径解析 |
| 3a. 声明与双向定型 (`sema/check.ts` → `verify/decl_check.ts`) | 入口签名 `checkDeclRules` 与 `checkPackageImplOverlap` 完全不变；向 Core AST 节点写 `ty` / `coerce` / `inst` / `iterFn` / `ext` / `itemTy` / `secondTy` / `binderTy` | 否 | `buildIndex`（`decl_index.ts`）仍唯一经 `installNameTable` + `unameOfKey` 按 `DeclKey` 唯一名建表，不新增任何表 |
| 3b. 借用与所有权检查 (`borrow_cfg/build.ts`, `ownership_checker.ts`) | 只读 Core 节点上的 `ty` / `coerce` / `itemTy` / `binderTy`（架构图纸 §5 坑 7） | 否（零改动） | 无新增表 |
| 3c–3d. 边界证明与效果推导 (`bounds_prover.ts`, `effect_inferencer.ts`) | 只读 Core AST，不直接导入 `decl_check` | 否（零改动） | 无 |
| 4. 参考后端 (`backend/js/gen.ts`, `jrt`) | 读 `typedCore`、Core 节点 `ty`/`coerce`/`inst`，调 `expandAliasWithMap`、`patOfType`、`serPat`（第 1 段改直接导入路径） | 仅 `gen.ts:52` 导入路径指向新唯一定义处，运行逻辑零改动 | 共用同一份 `expandAliasWithMap`、`patOfType`、`serPat`，无第二份拷贝 |

---

## 5. 影响面与触点（SOP §4.2 第 3 项）

### 5.1 `docs/tests/patch_census.py` 逐文件模拟实测与修改方案

`docs/tests/patch_census.py:15`–`:20` 目前写死扫描列表 `FILES = ["verify/decl_check.ts", ...]`。
- **若不改 `patch_census.py`：** 代码搬入 `verify/decl_check/*.ts` 后将脱离统计视野，`decl_check.ts` 行从 `5 / 3 / 4 / 140 / 34 / 0 / 6` 跌向全 `0`，制造补丁指标大幅“下降”的假象并丧失后续切片对 `verify/decl_check/*.ts` 的监控。
- **拆分后各文件预期分布（在 `0caf49ce` 上按 `patch_census.py` 原正则表达式逐行模拟：每行归到它所属定义的目标模块，`F` 按模块内各自的 `cur` 函数名计，合计与 `0caf49ce` 现行单文件 `5 / 3 / 4 / 143 / 34 / 0 / 6` 完全相同）：**

| 文件 | S | F | T | R | W | K | G | 说明 |
| :-- | --: | --: | --: | --: | --: | --: | --: | :--- |
| `verify/decl_check/codes.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/decl_check/type_utils.ts` | 1 | 1 | 0 | 4 | 7 | 0 | 0 | `S=1` 来自 `EXPR_KINDS` |
| `verify/decl_check/impl_pat.ts` | 0 | 0 | 0 | 1 | 2 | 0 | 0 | — |
| `verify/decl_check/decl_index.ts` | 0 | 0 | 0 | 4 | 0 | 0 | 0 | — |
| `verify/decl_check/context.ts` | 0 | 0 | 4 | 9 | 1 | 0 | 0 | `T=4` 来自 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap` |
| `verify/decl_check/ctfe.ts` | 0 | 0 | 0 | 2 | 6 | 0 | 0 | — |
| `verify/decl_check/bounds.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 | — |
| `verify/decl_check/literals.ts` | 1 | 1 | 0 | 5 | 3 | 0 | 0 | `S=1` 来自 `literalValued` |
| `verify/decl_check/compat.ts` | 0 | 0 | 0 | 9 | 1 | 0 | 0 | `derefOf` 带入 `W=0`、`R=0` |
| `verify/decl_check/operators.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0 | — |
| `verify/decl_check/call_sig.ts` | 0 | 0 | 0 | 24 | 1 | 0 | 0 | — |
| `verify/decl_check/synth.ts` | 3 | 1 | 0 | 12 | 3 | 0 | 0 | `S=3` 来自 `synthShell`/`synthRaw`/`exprDiverges` |
| `verify/decl_check/unprovable.ts` | 0 | 0 | 0 | 8 | 2 | 0 | 0 | — |
| `verify/decl_check/probe_guard.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/decl_check/member_access.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/decl_check/patterns.ts` | 0 | 0 | 0 | 3 | 3 | 0 | 0 | `R=3` 含 P-28 的 `R2` 裁定编号注释 2 处 |
| `verify/decl_check/check.ts` | 0 | 0 | 0 | 42 | 2 | 0 | 5 | `G=5` 来自负整数字面量与管道 `.grouped`/`.pipe`；`R=42` 含 P-28 的 `R1` 裁定编号注释 1 处 |
| `verify/decl_check/decl_rules.ts` | 0 | 0 | 0 | 9 | 0 | 0 | 1 | `G=1` 来自 `numLit` |
| `verify/decl_check.ts` | 0 | 0 | 0 | 2 | 0 | 0 | 0 | — |
| **子项合计（目标值，待实测）** | **5** | **3** | **4** | **143** | **34** | **0** | **6** | **与 `0caf49ce` 现行单文件 `5 / 3 / 4 / 143 / 34 / 0 / 6` 守恒** |

*注：`F` 列按 `0caf49ce` 逐行模拟得 `3`（表中值）；实测可能是 `3` 或 `4`，原因：`patch_census.py:27` 的 `FUNC` 正则要求单行函数头以 `{` 结尾；原 `:5974` `const exprDiverges = (...)` 多行箭头头未命中 `FUNC`，与前文合并记在同一桶内；拆出改为 `export function exprDiverges(...)` 后若函数头单行以 `{` 结尾会被识别为独立函数名，使 `F` 从 `3` 变为更准确的 `4`。*

- **修改方案（`R3`：用户 2026-11-19 取 A，第 1 段同批改）：** 在 `docs/tests/patch_census.py` 的 `census(root)` 中，当 `os.path.isdir(os.path.join(root, "src", "verify/decl_check"))` 为真时，自动将其下排序后的 `verify/decl_check/*.ts` 并入扫描文件列表。这样新树对照旧树（`<当前>/compiler <基准>/compiler`）时，`**合计**` 行自动对旧单文件与新文件组求和比对，每一段都能直接核验 `S/T/R/W/K/G` 增减全为 `0`。

### 5.2 全仓工具与文档触点表

| 触点文件 | 现行位置与行为 | 是否要改 | 在哪一段改 |
| :--- | :--- | :--- | :--- |
| `docs/tests/patch_census.py` (`:15`–`:35`) | 硬编码 `verify/decl_check.ts` | **是**（若 `R3` 取 A）：动态并入 `verify/decl_check/*.ts` | 第 1 段 |
| `compiler/src/backend/js/gen.ts` (`:52`) | 从 `decl_check.ts` 导入 7 个符号 | **是**：拆成从 `decl_check.ts`、`type_utils.ts`、`impl_pat.ts` 各自唯一定义处导入 | 第 1 段 |
| `compiler/tools/ty_audit.ts` (`:32`) | 从 `decl_check.ts` 导入 `tyWriteAudit`（E36） | **是**：改从 `decl_check/synth.ts` 导入 | 第 4 段 |
| `compiler/tests/core/typed_core_tests.ts` (`:21`) | 从 `decl_check.ts` 导入 `probeInvariantCheck`（E31） | **是**：改从 `decl_check/probe_guard.ts` 导入 | 第 4 段 |
| `compiler/src/sema/check.ts` (`:20`) | 导入 `checkDeclRules`、`checkPackageImplOverlap` | **否**（留在 `verify/decl_check.ts`） | — |
| `compiler/tests/sema/type_tests.ts` (`:31`) | 导入 `checkDeclRules` | **否**（留在 `verify/decl_check.ts`） | — |
| `compiler/src/state_reset.ts` (`:56`) | 豁免登记 `verify/decl_check.ts#typedCore` | **否**（`typedCore` 留在 `verify/decl_check.ts`） | — |
| `compiler/tools/state_scan.ts` / `state_guard.ts` (`:64`–`:70`) | `listTs(srcDir)` 递归扫描 `compiler/src/` 下全部 `.ts` | **否**（新目录 `src/verify/decl_check/` 自动在 E37 扫描范围内） | — |
| `compiler/tools/sym.ts` (`:62`–`:75`) | 递归扫描 `src/`；`--in decl_check` 按路径子串 `includes("decl_check")` 过滤 | **否**（`src/verify/decl_check/*.ts` 路径含 `decl_check`，自动命中） | — |
| `compiler/tools/regress.ts`（E1–E39） | 无硬编码 `decl_check.ts` 路径（仅经 E9/E31/E36 间接调用上述测试/工具） | **否** | — |
| `docs/rules/compiler_architecture_guide.md` (`:28,:49,:84-106,:155-160,:181`) | §2.4 为旧版 8,904 行单文件行号地标表 | **是**：把 §2.4 替换为 `verify/decl_check/` 模块职责与入口符号表，同步 §1 与 §3 | 第 5 段收官 |
| `docs/tests/2026-11-16_*_probes/*.py` 等历史变异脚本 | 历史验收一次性存档脚本，不在 `regress` 中 | **否**（只读历史记录，不改） | — |

### 5.3 AST 节点构造与身份键触点核查（SOP §4.2 第 3 项 & `lessons.md` 第 13 条）

本次拆分**不新增、不删除、不改名任何 AST 节点字段**，`core/ast.ts` 的 `NON_CHILD_KEYS`（`:78`）保持不变。`decl_check.ts` 内所有手造或浅拷贝 `TypeName` / `TypeExpr` 节点的位置（如 `:1612` `declTy`、`:4879` `stripOpaque`、`:4902` `fillOpaque`、`:9599` `ImplDecl` 的 `selfT` 保留 `declKey`/`declSegs`）均**原封不动随所属函数整体搬迁**，不改任何一行构造表达式。

---

## 6. 分段实施计划（5 段渐进式零差异拆分）

编码任务按 [`git_commit.md`](../../rules/git_commit.md) §2 与 [实施 SOP](../../rules/implementation_sop.md) §6 第 8 条分 **5 段**依次提交（每段一条 `refactor(compiler)`，可跨会话按段交接；全部完成后补任务日志 `docs(tasks)`）。**任何一段未达“零差异 + 门禁全绿 + 零重复定义”即停下排查，不进入下一段。**

### 6.0 机械改写机制与等价性核对（附录 A `M1`）

`impact_scan` 与 `regress` 只能证明“语料上的诊断不变”，没有语料覆盖的路径若搬错，它们看不出来；`checkDeclRules` 内 213 个内部函数在 `0caf49ce` 上有 **1,673 处直接调用点**（用附录 B 末尾的调用图脚本统计，与 §2.1 同一套 `TypeChecker` 解析：被调用方是内部函数声明、调用表达式的被调用者直接是该标识符；同一脚本在 `e97a8c34` 上得 1,639 处。验收线按函数名计数的约 1,883 含非调用引用，口径不同），第 2 段还要把 29 项共享绑定改成 `dc.*`。所以搬迁不手改，并且每段都有一个脚本证明“搬迁前后函数体逐字等价”。

**（a）改写机制：基于 TypeScript AST 的 codemod，不手改。**

- **脚本与清单：** `compiler/tools/decl_split.ts`（codemod，子命令 `plan` / `apply --segment N`）与 `compiler/tools/decl_split_manifest.ts`（唯一的归属清单：符号 → 目标模块、共享绑定 → `dc` 路径、`<main:起-止>` 执行块 → 目标函数；内容取自 §3.3 与 §2.3）。两者与 §2.1 审计脚本共用解析方式（`ts.createProgram` + `TypeChecker`），第 1 段随代码一起提交。
- **搬迁：** 按清单取每个符号声明的**原始文本**（含紧邻的前导注释，不经打印器重排），写进目标模块并加 `export`；目标模块头部的 `import` 由脚本按“引用符号 → 所在模块”自动生成，不手写。
- **`dc` 改写（第 2 段起）：** 凡是搬出闭包的内部函数，脚本（1）在形参表首位加 `dc: DeclCheckCtx`；（2）用符号解析（不是按名字匹配，局部同名遮蔽不会被误改）把对共享绑定的读写改成 `dc.<分组>.<字段>`——`ctx = x` 改 `dc.state.ctx = x`，`notes.callInst` 改 `dc.ledger.callInst`，`notes.ctorInst` 改 `dc.ledger.ctorInst`；（3）把对已搬迁内部函数的每个调用 `f(a, b)` 改成 `f(dc, a, b)`（零参 `f()` 改 `f(dc)`）。对仍留在闭包里的代码，调用点同样改写，用闭包里唯一的 `const dc = createDeclCheckCtx(...)`。
- **失败即停：** 搬迁集合必须对引用封闭——被搬函数若引用了尚未搬的内部函数，脚本报错列出并终止（§3.4 的层序保证按段次序不会发生）；对已搬函数的**非调用引用**（当回调传递、取地址）脚本只报告、不自动改，逐个手改并写进任务日志（这是等价性核对里唯一需要逐条说明的“不同”）。
- **绑定初始化：** 29 项共享绑定的初始化表达式由清单记下旧声明的位置，写进 `createDeclCheckCtx` 对应字段；它们不是函数，由（b）的第二项核对。

**（b）等价性核对脚本：** `compiler/tools/decl_split_equiv.ts`，用法 `node tools/decl_split_equiv.ts --prev <上一段副本>/compiler --cur <本段副本>/compiler`。

1. **函数核对：** 对清单里**每个已搬迁的符号**（不只是本段新搬的，防止后段改坏前段），在 `--prev` 里取旧声明（顶层、闭包内部、或 `<main:起-止>` 执行块——执行块按清单把旧语句序列拼接，与新函数体的语句序列比较），在 `--cur` 里取新声明，两边**规范化**后逐字比较：
   - 解析成 AST，去掉全部注释、去掉 `export` 修饰；
   - **新侧**再做三类逆向还原：① `dc.<分组>.<字段>` → 旧闭包变量名（按清单表，`dc.ledger.callInst` → `notes.callInst` 等）；② 删除首位形参 `dc: DeclCheckCtx`；③ 删除每个对清单内函数的调用的首位实参 `dc`；
   - 用 `ts.createPrinter({ removeComments: true })` 打印，比较字符串。
   - **允许的差异只有三类：** 闭包变量改成 `dc.<分组>.<字段>`；新增的 `dc` 形参与实参；`import` / `export` 头。其余任何差异（包括 `dc` 出现在“首位实参”以外的位置、`{ ...dc }` 展开）都算“不同”。
2. **绑定初始化核对：** 把 `createDeclCheckCtx` 里 29 项字段的初始化表达式规范化后，与清单记的旧声明初始化表达式比较（`notes` 拆成 `callInst`、`ctorInst` 两项，各自对应 `new Map()`）。
3. **覆盖核对：** 清单符号在 `--cur` 里**恰好出现一次**，且该段已搬的符号在 `decl_check.ts` 里不再有同名定义；`--prev` 里存在而 `--cur` 里两处都找不到的符号算“不同”。
4. **（验收线要求，第 1 段核对报告 `S1`）执行块覆盖：** 对闭包里每段执行语句——不论本段是否把它并进目标函数——都要纳入比较：旧侧把配方各部分折成“在 `at` 处调一次入口”，工厂拿走的执行块不留，其余执行块各自规范化，与新侧闭包里的语句序列逐项对照；语句数、次序、内容任何一项对不上算“不同”。
5. **（`S2`）绑定等价：** 对每个被比较的符号、配方入口、工厂、余下执行块，用 `TypeChecker` 把其中每个非局部标识符解析到原始声明（清单符号 `sym:名字`，外部模块导出 `ext:<相对路径>#名字`，全局 `global:名字`），新旧两侧按出现次序逐个对照；防同名不同源的导入、局部遮蔽改变语义。
6. **（`S3`）反向覆盖：** 两棵树里每个顶层声明、闭包内部声明、配方 / 工厂入口里的直接声明都必须在清单里；清单外多出的声明算“不同”，防搬迁夹带新逻辑。
7. **输出：** `等价性核对：相同 N / 不同 0`（N 为函数核对数加绑定初始化核对数）；不同的逐条列出，附统一差异（unified diff）与一行原因；有“不同”则退出码 1。**有说明的“不同”（如非调用引用）也计入“不同”，不得悄悄放行**，任务日志里逐条写明原因，由验收线判断。

**（c）门禁位置：** 这个脚本列进下面“通用单段门禁”第 5 条，以及 §7 的防线清单 `FC-10`。第 1 段（只搬顶层纯函数，没有 `dc` 改写）也要跑，此时只会出现 `import` / `export` 头一类差异。

### 6.1 第 2 段实施中对设计卡的偏离与补充（编码方记，待验收线确认）

第 2 段（`987ea1a1`）按设计卡落地，下面几处与卡里写法不同或卡里没写，原因与处理如下；**行为不变**由 `impact_scan` 0 差异与等价性核对（相同 389 / 不同 0）证明。

1. **`dc` 形参只给需要的函数（卡 §6.0 (a) 第 (1) 条改为不动点规则）。** 搬出闭包的内部函数里，凡是直接或间接碰共享绑定（含调用需要 `dc` 的函数）的才加首位形参 `dc`（60 个函数）；本段搬迁的 98 条声明里其余 38 条（纯函数，以及常量与类型）不加，例如 `effect`、`tyNoteKey`、`notePrio`、`wrapConstInt`、`tyHasOpaque`、`stripOpaque`、`type_utils.ts` 的 13 条纯工具与 `Noted` / `FnCtx` / `Fence` / `ConstVal` 四个类型。原因：给纯函数硬塞 `dc` 会让 `type_utils.ts` 这类“读写 `dc` 字段：无”的模块反向依赖 `context.ts`。所以 `effect` 是 `effect(apply)`，不是卡里写的 `effect(dc, apply)`——它仍是唯一读 `probing()` 的出口，`FC-5` 的判据不变。
2. **非调用引用自动包成箭头（卡 §6.0 (a) 原写“只报告不自动改”）。** 5 处：`showType` 两处（`.map(showType)`）、`diag` 当回调传给 `checkErrorDecl`（在 `checkErrorDeclsAndTypeTree` 里）和传给 `checkTraitImpl`（闭包里余下的执行块）。包装形如 `(code, msg, span, fix?: string) => diag(dc, code, msg, span, fix)`，形参表照原函数转发；等价性核对把“箭头只转发”还原成函数名，新侧带 `dc` 实参的计入“回调包装还原”。
3. **`ConstVal` 放 `context.ts`（卡 §3.3 写在 `ctfe.ts`）。** `DeclCheckCache.constValCache` 的类型要用它，放 `ctfe.ts` 会让第 5 层的 `context.ts` 对第 6 层做类型 import，`FC-8` 的层序判据不过。`ctfe.ts` 反过来从 `context.ts` 引它。
4. **`generics`、`seen`、`walkTypes` 作为 `checkErrorDeclsAndTypeTree(dc)` 的内部定义（卡 §2.3 第 IV 组写 `seen` 是 `walkTypes` 内部局部变量，不成立）。** `seen` 在原闭包里是 `walkTypes` 递归调用共享的去重集，做成 `walkTypes` 内部局部变量会让每层递归各有一份，语义会变；`generics` 由紧邻的执行块填充、由 `walkTypes` 读。所以入口函数体按原次序依次放：`generics` 声明、填充循环、`seen` 声明、`walkTypes` 定义、`walkTypes(file)` 调用——五段原语句原样拼接（配方 `RECIPES`），`walkTypes` 是入口函数里的嵌套函数。
5. **别名 `normalize` 删除并改调 `normalizeTy(dc, …)`（卡 §2.3 第 IV 组）在本段落地**，因为 `normalizeTy` 本段搬走。`compat`、`typeSame`、`noteCompat`、`valueOperand` 里的 6 处调用随之改写；等价性核对旧侧做 `normalize → normalizeTy` 的同名还原（清单 `ALIASES`）。
6. **与 `dc` 重名的既有局部变量改名 `dcast`。** `checkPattern`、`bindPattern`、`checkPatternShape` 里各有一个 `const dc = dynDowncast(…)`（向下转型结果），会遮蔽 `dc` 形参，`tsc` 当场红。codemod 把这三个函数里的这些局部变量改名 `dcast`（清单 `RENAME_LOCAL`，等价性核对旧侧做同样改名）。这是卡 §6.0 三类允许差异之外的一类，有清单、有还原。
7. **导入名预扫与 `typeid` 形参预扫并进 `createDeclCheckCtx`（卡 §3.3 原就是这么写）。** 这两段原来在闭包中间执行，现在在构造时执行。依据：它们读写的 `importedNames` / `importPathSegs` / `importCAliases` / `fnTypeidParams` 在原闭包里是后面才声明的 `const`，之前执行的代码若读它们会当场 TDZ 报错，所以之前没有任何读取；`moduleGated`（`featureGate` + `checkTypeWellformed`）同理，只是求值时点提前。`impact_scan` 0 差异。**这一条请验收线重点看**：`moduleGated` 提前求值会改变 `skip_audit` 事件的发生次序（次数不变，`skip_gate --census` 四类计数两边相同）。
8. **补标注（`FC-3`）增 3 项：** `DISCRETE_CONST_SCALARS`、`BUILTIN_HOSTS`、`DEFERRED_CTORS` 补 `ReadonlySet<string>`（`ANNOTATE` 共 12 项，等价性核对单独计数）。
9. **闭包内搬出的代码去掉两格缩进**，但模板字符串、字符串字面量内的行不动（避免改字符串内容）；规范化用打印器，不受缩进影响。
10. **`E38` 耗时守卫在并发跑其它门禁时会偶发超阈值**（本段第一次并发跑出现 `add500 2.04 秒 / meth400 5.67 秒`）；单独连跑三遍，基线与本段都是 `opt16 0.25～0.27、add500 0.44～0.46、meth400 1.12～1.25`。`regress` 里的 `E38` 是通过的。以后耗时只看单独跑的数。

### 通用单段门禁（第 1～5 段每段必跑）

**运行环境（附录 A `m6`）：所有门禁在 Linux 环境跑。** `state_scan.ts` 在原生 Windows 下路径分隔符不匹配会扫出 0 项（§8.1 第 2 条），在那里跑 E37 形同虚设。本任务第 0 步实测环境：`Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`；每段任务日志首行贴 `uname -srm; node -v`。


1. **类型与全量回归（导出副本 G4）：** `tsc` 0 错误；导出副本上 `node tools/regress.ts`（E1–E39 全过，含 E34 `skip_gate`、E36 `ty_audit --gate`、E37 `state_guard`、E38 `check_perf_guard`、E39 `op_method_parity`）与 `node tools/regress.ts --catalog`。
2. **全仓诊断零差异（硬门槛）：** 导出上一段提交副本 `$PREV` 与本段提交副本 `$CUR`，运行 `node tools/impact_scan.ts "$PREV" "$CUR"`，**新增拒绝、新增接受、其他诊断变化、异常变化四项必须全部为 `0`**。
3. **补丁指标守恒：** `python3 docs/tests/patch_census.py "$CUR/compiler" "$PREV/compiler"`，`**合计**` 行 `S`、`T`、`R`、`W`、`K`、`G` 变化全部为 `0`（`F` 仅允许 §5.1 说明的 `0` 或 `+1`）。
4. **无转发层与无重复定义 `grep` / AST 判据（每段必跑；`DUPLICATES=0` 的脚本把 `decl_check.ts` 与 `decl_check/*.ts` 的顶层声明合在一起查）：**
   ```bash
   # (a) 严禁任何 re-export 转发语句（输出必须为 0 行）
   git grep -n -E 'export\s*(\*|\{)[^;]*from' compiler/src/verify/decl_check.ts compiler/src/verify/decl_check/
   # (b) 顶层函数 / 类型 / 常量名跨 decl_check.ts 与 decl_check/*.ts 全局唯一（输出必须为 DUPLICATES=0）
   (cd compiler && node --input-type=module <<'EOF'
   import ts from "typescript";
   import { readdirSync, readFileSync, existsSync } from "node:fs";
   const files = ["src/verify/decl_check.ts", ...(existsSync("src/verify/decl_check") ? readdirSync("src/verify/decl_check").filter(f => f.endsWith(".ts")).map(f => `src/verify/decl_check/${f}`) : [])];
   const seen = new Map(), dups = [];
   for (const f of files) {
     const sf = ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.ES2024, true);
     for (const st of sf.statements) {
       const names = ts.isFunctionDeclaration(st) && st.name ? [st.name.text]
         : (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) ? [st.name.text]
         : ts.isVariableStatement(st) ? st.declarationList.declarations.map(d => d.name.getText(sf)) : [];
       for (const n of names) { if (seen.has(n)) dups.push(`${n}: ${seen.get(n)} & ${f}`); else seen.set(n, f); }
     }
   }
   for (const d of dups) console.log("DUP", d);
   console.log(`DUPLICATES=${dups.length}`);
   process.exit(dups.length ? 1 : 0);
   EOF
   )
   ```

5. **等价性核对（附录 A `M1`，每段必跑）：** `node tools/decl_split_equiv.ts --prev "$PREV/compiler" --cur "$CUR/compiler"`，输出必须是 `等价性核对：相同 N / 不同 0`；N 与本段清单数目对得上，原样粘贴进任务日志。

### 各段内容与预计规模

| 段号 | 搬迁内容 | 新文件预计行数（均为目标值，待实测） | 本段额外检查 |
| :---: | :--- | :--- | :--- |
| **第 1 段**<br/>顶层拆出 | 不动 `checkDeclRules` 闭包体，先拆出文件顶层与底部纯函数/索引：<br/>1. 建 `decl_check/codes.ts`、`decl_check/type_utils.ts`（先收顶层部分 + `:9934` `keyOf`）、`decl_check/impl_pat.ts`、`decl_check/decl_index.ts`（附录 A `m1`）；<br/>2. 更新 `backend/js/gen.ts:52` 直接从新模块导入 `expandAliasWithMap`、`patOfType`、`serPat`、`ImplPat`、`ImplPatArg`；<br/>3. 同步更新 `docs/tests/patch_census.py`（`R3` 取 A）。 | `codes.ts` ~140 行<br/>`type_utils.ts` ~470 行<br/>`impl_pat.ts` ~300 行<br/>`decl_index.ts` ~570 行<br/>（`decl_check.ts` 降至 ~8,880 行） | 跑通用门禁 1～5；验证 `patch_census` 新旧对照 `**合计**` 全 `0` |
| **第 2 段**<br/>上下文显式化 + CTFE 与约束层 | 1. 建 `decl_check/context.ts`（`DeclCheckCtx` 四分组、`createDeclCheckCtx`、`effect`/`diag`/`noteCall`/`noteCtor`、路径与类型名基础查询），**一次性把 `checkDeclRules` 内全部 29 项共享绑定切换为 `dc.*` 访问并删去原闭包变量**（禁同步桥接），将剩余纯工具补入 `type_utils.ts`；<br/>2. 拆出 `decl_check/ctfe.ts` 与 `decl_check/bounds.ts`（含文件底部 `:10181` `checkErrorDecl`）。 | `type_utils.ts` 增至 ~500 行<br/>`context.ts` ~380 行<br/>`ctfe.ts` ~690 行<br/>`bounds.ts` ~790 行<br/>（`decl_check.ts` 降至 ~7,100 行） | 跑通用门禁 1～5；因新增模块顶层 `ReadonlySet` 常量，按 SOP §5 G4 额外跑一次 `node tools/regress.ts --full --with-cli` 验证跨用例零残留 |
| **第 3 段**<br/>字面量、兼容与算符层 | 拆出全部不依赖 `synth`/`check` 的中层判定模块：<br/>1. `decl_check/literals.ts`；<br/>2. `decl_check/compat.ts`；<br/>3. `decl_check/operators.ts`（含 `instantiateSig`、`memberCallSig`、`opCallOf`、`validateOperatorMethod`）。 | `literals.ts` ~250 行<br/>`compat.ts` ~430 行<br/>`operators.ts` ~490 行<br/>（`decl_check.ts` 降至 ~6,030 行） | 跑通用门禁 1～5；重点核对 E32（转换网格 v2）与 E39（`op_method_parity`） |
| **第 4 段**<br/>调用签名、定型、可证性与模式层 | 1. 拆出 `decl_check/call_sig.ts` 与 `decl_check/synth.ts`（唯一互递归对），更新 `tools/ty_audit.ts:32` 导入 `tyWriteAudit`；<br/>2. 拆出 `decl_check/unprovable.ts`、`decl_check/probe_guard.ts`、`decl_check/member_access.ts`（附录 A `m2`），更新 `tests/core/typed_core_tests.ts:21` 从 `probe_guard.ts` 导入 `probeInvariantCheck`；<br/>3. 拆出 `decl_check/patterns.ts`。 | `call_sig.ts` ~890 行<br/>`synth.ts` ~720 行<br/>`unprovable.ts` ~290 行<br/>`probe_guard.ts` ~80 行<br/>`member_access.ts` ~300 行<br/>`patterns.ts` ~450 行<br/>（`decl_check.ts` 降至 ~3,500 行） | 跑通用门禁 1～5；核对 `typed_core_tests.ts` 中 `probeInvariantCheck` 自检与 `ty_audit.ts --gate` 写入冲突 = 0 |
| **第 5 段**<br/>双向核对核心、声明级规则与文档收官 | 1. 拆出 `decl_check/check.ts`（`R1` 取 A，`stmtCheck` 不另拆）与 `decl_check/decl_rules.ts`（含文件底部 `:9944`–`:10179` `checkTraitImpl` 及关系域辅助）；<br/>2. `verify/decl_check.ts` 收口为薄编排入口；<br/>3. 更新 `docs/rules/compiler_architecture_guide.md` §1、§2.4、§3；<br/>4. 对相对基准 `0caf49ce` 做一次端到端总对照（`impact_scan` + `patch_census` + 新种子 `fuzz --n 3000`）。 | `check.ts` ~1,950 行<br/>`decl_rules.ts` ~680 行<br/>`decl_check.ts` ~90 行 | 跑通用门禁 1～5 + 相对基准 `0caf49ce` 全程 `impact_scan` 零差异 + `node tools/fuzz.ts --n 3000 --seed 20262611 --show 0` + 防线清单 FC-1～FC-10 逐号回填 |

---

## 7. 必做失败关闭防线清单（SOP §4.2 第 4 项）

编码任务每段及最终 G4 时，须在任务日志中逐号对照本清单回填核验结论与 `文件:行号`；任何一条查不过，立即停下修复，不得放行进入下一段：

1. **FC-1 零转发层与零重复定义：** `verify/decl_check.ts` 与 `verify/decl_check/*.ts` 中严禁出现 `export { ... } from` 或 `export * from`，严禁同一顶层函数/常量/类型在两处各留一份。
   - **怎么查：** 执行 §6 通用门禁第 4 条的 `git grep` 与 AST 顶层符号唯一性脚本。
   - **查不过怎么办：** 删除旧位置的残留定义或 re-export，将所有调用方直接指向唯一定义模块。
2. **FC-2 零中间同步桥接：** 第 2 段引入 `DeclCheckCtx` 时，禁止在 `checkDeclRules` 闭包内保留 `let ctx` / `let activeCandidateSets` / `let instUndet` 等镜像变量再于调用前后与 `dc` 双向拷贝。
   - **怎么查：** `checkDeclRules` 函数体内 `let` 声明数必须为 **0**，且除 `const dc = createDeclCheckCtx(...)` 外不再声明任何状态容器。
   - **查不过怎么办：** 删除镜像局部变量，所有未拆出函数直接读写 `dc.state.*` / `dc.ledger.*`。
3. **FC-3 零新增模块级可变状态（E37 守卫）：** 搬到模块顶层的 13 个集合/表常量（§2.3 第 III 组）和 §2.3 第 III′ 组列出的文件顶层只读容器（附录 A `m3`：`FLOATS`、`SCALARS`、`TYPE_KINDS`、`EXPR_KINDS`、`ALLOWED_OPERATORS`、`BINARY_ARITH_BIT_OPS`、`INT_BYTES`、`INT_RANGES`、`SYNTH_ERROR_METHODS`；`FIX` 已是 `as const`，不用补）必须全部带 `ReadonlySet` / `ReadonlyMap` / `ReadonlyArray` / `Readonly` 类型标注或 `as const`（`state_scan.ts` 的 `declaredReadonly` 认这几种写法），**搬迁时补标注，补标注不得改变推断出的键类型**（例如 `FixCode` 仍须等于 `keyof typeof FIX`）；全模块组除 `decl_check.ts` 原有的 `typedCore`（已在 `state_reset.ts:56` 豁免）及只读容器壳 `tyWriteAudit` / `probeInvariantCheck` 外，不得出现任何模块级 `let` 或运行期可写顶层容器。
   - **怎么查：** 跑 `node tools/state_guard.ts`（E37），断言扫描项与登记项仍为 15 项（复位 12、豁免 3），0 处不一致；第 2 段加跑 `regress --full --with-cli`。
   - **查不过怎么办：** 若误引入模块级可变状态，立即迁回 `DeclCheckCtx` 对应分组；禁止在未请示用户的情况下往 `STATE_REGISTRY` 新增豁免或复位项。
4. **FC-4 `DeclCheckCtx` 防杂物袋硬上限：** `DeclCheckCtx` 顶层只允许 `in`、`ledger`、`state`、`cache` 四个分组，叶字段总数 **≤32**（设计值 30）；单函数/单模块私有的局部状态（§2.3 第 IV 组 9 项）、编译期常量（§2.3 第 III 组 13 项）及函数回调指针一律禁止放进 `DeclCheckCtx`。
   - **怎么查：** 审查 `decl_check/context.ts` 中四个接口的属性总数与类型（不得含函数类型字段 `(...args) => ...`）。
   - **查不过怎么办：** 单模块私有表退回该模块函数局部变量；跨模块调用一律走静态 ES `import`。
5. **FC-5 探阶段纯性零退化：** 任何对 AST 节点字段（`ty` / `coerce` / `inst` / `ext` / `?.` 改写）及 `dc.ledger.*` 的写入，必须且只能经 `context.ts` 的 `effect(dc, () => ...)` 执行；`probeGuard`（`probe_guard.ts`）必须完整挂载对 `dc.ledger` 全部 9 项（8 个容器方法拦截 + `instUndet` 身份比对）、`dc.state.newStackOperand`、`skipEvents()` 及全文件 `Expr` 节点 `ty`/`coerce`/`inst` 的快照校验。
   - **怎么查：** 跑 `node tests/core/typed_core_tests.ts`（含 `probeInvariantCheck.on = true` 用例）与 `node tools/ty_audit.ts --gate`（E36 写入冲突 = 0），并人工核对 `probe_guard.ts` 的 `probeGuard` 监控列表与 `DeclCheckLedger` 的 9 个字段一一对应。
   - **查不过怎么办：** 将绕过 `effect()` 的写入收回关口函数，补齐 `probeGuard` 漏监字段。
6. **FC-6 栈式状态成对恢复：** `dc.state` 的 `ctx`、`activeCandidateSets`、`settleCover`、`pendingUnprovable`、`newStackOperand` 在每一处进入子作用域前保存旧值，退出时原样恢复（其中 `inSettleExtent` 与 `check` 必须保留 `try ... finally`）。
   - **保持原样、不顺手对齐（附录 A `m4`）：** `StructDecl` 的 `invariant` 子句检查（`0caf49ce` `decl_check.ts:9548`–`:9558`）只切换 `ctx`、不同步设置 `activeCandidateSets`，而 `visitFn`（`:9497`）与 `ClosureExpr`（`:8562`）都同步设置。这是读代码得出的不对称，**第 2 段把两个字段并进 `dc.state` 时必须原样保留，不得顺手补齐**；现状已有探针确认（§8.1 第 1 条与 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/`：泛型结构体 `W<T: A | B>` 的 `invariant need(self.v)` 误报 `E0515`，同样的调用写在 `fn` 或 `impl` 方法里零诊断）。如有人认为该修，另开台账。
   - **怎么查：** `git grep -n 'dc\.state\.' compiler/src/verify/decl_check/` 逐处核对每个赋值点都有成对恢复；`StructDecl` 不变式处不出现对 `dc.state.activeCandidateSets` 的赋值；探针目录里 `inv.jn` 的诊断前后相同。
   - **查不过怎么办：** 补齐 `saved` 保存与恢复（异常路径用 `try ... finally`）。
7. **FC-7 行为与诊断次序完全不变：** 每一段相对上一段、以及第 5 段相对基准 `0caf49ce`（拆分前最后一个提交；`e97a8c34` 之后主线三单已使 `impact_scan` 在历史探针目录有预期变化，所以终点对照只能用 `0caf49ce`），全仓 `.jn`/`.jni` 检查结论与诊断完全一致，`skip()` 四类计数不变。
   - **怎么查：** `node tools/impact_scan.ts "$PREV" "$CUR"` 四项差异全为 `0`；`node tools/skip_gate.ts --census` 四类计数与基准 `0caf49ce` 完全相同。
   - **查不过怎么办：** 立即回查当段 `checkDeclRules` 编排顺序或惰性求值顺序，消除差异前禁止提交或进入下一段。
8. **FC-8 模块依赖方向守卫：** 除 `call_sig.ts ↔ synth.ts`（`R1` 取 A，全图唯一一对）外，其余所有模块严禁出现逆层序的反向 `import`；互递归对的两个模块顶层严禁在模块加载期调用对方导出的函数。
   - **怎么查：** 按 §3.2 层序表（19 层）对 `compiler/src/verify/decl_check/*.ts` 的 `import` 声明跑拓扑序断言脚本（§3.2 的层序与模块间边已在 `0caf49ce` 上用调用图脚本验证：除 `call_sig → synth` 外无上行边），逆向边只允许命中已声明的互递归对。
   - **查不过怎么办：** 将被下层需要的纯基础查询下沉至对应下层模块，消除意外环依赖。
9. **FC-9 检查耗时不回退（E38 守卫）：** `dc` 全程以单对象引用传参（禁止 `{ ...dc }` 展开拷贝）；`settleCover`（`D107`）与 `constValCache` 缓存命中逻辑不变。
   - **怎么查：** 每段跑 `node tools/check_perf_guard.ts`，`opt16`（≤3s）、`add500`（≤2s）、`meth400`（≤5s）全部通过，且耗时相对 §1.1 基线（v1 在 `e97a8c34` 上 `0.40s / 0.65s / 1.38s`，`0caf49ce` 上本机实测 `0.25s / 0.46s / 1.30s`）无量级退化。
   - **查不过怎么办：** 排查是否在热路径引入了对象浅拷贝或重复 AST 遍历（如 `probeExprs` / `settleCover` 被意外重置）。

10. **FC-10 搬迁机械等价（附录 A `M1`）：** 每段搬迁的函数体、执行块、共享绑定初始化，与上一段提交里的旧文本规范化后逐字相同，允许的差异只有闭包变量改 `dc.<分组>.<字段>`、新增的 `dc` 形参与实参、`import` / `export` 头三类。
    - **怎么查：** `node tools/decl_split_equiv.ts --prev "$PREV/compiler" --cur "$CUR/compiler"`，必须输出 `等价性核对：相同 N / 不同 0`（§6.0 (b)，含执行块覆盖 `S1`、绑定等价 `S2`、反向覆盖 `S3`）。
    - **查不过怎么办：** 逐条看列出的差异（含 `S1`～`S3`）：属于搬迁手误的，回到 codemod 修改清单或规则重跑，不手改搬出的文件；属于非调用引用等必须手改的，写进任务日志逐条说明，交验收线判断。

---

## 8. 风险、顺带发现与待裁定

### 8.1 顺带发现（按交接单纪律不顺手修，仅在此记录供验收线决定是否登记台账）

1. **`StructDecl` 不变式检查中 `activeCandidateSets` 与 `ctx.typeParamSets` 不对称（`decl_check.ts:9548`–`:9558`）：** `visitFn`（`:9497`）与 `ClosureExpr`（`:8562`）在切换 `ctx` 时都同步设置了 `activeCandidateSets = ctx.typeParamSets`，但 `StructDecl` 的 `invariant` 子句检查（`:9549`）只切换了 `ctx`，未同步设置 `activeCandidateSets`。若泛型结构体的 `typeParams` 带类型集约束且在 `invariant` 内触发 `satisfiesTrait` / `implBoundFailures`，会读到外层空的 `activeCandidateSets`。本次拆分按“行为完全不变”铁律原样保留两字段独立读写（FC-6 写明“保持原样、不顺手对齐”）。
   - **探针实测（附录 A `m4`，`0caf49ce`，`docs/design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/`）：** 不对称确实可观测。`trait Tr { fn t(self) -> bool }`，`A`、`B` 都实现 `Tr`，`fn need<U: Tr>(u: U) -> bool`：`struct W<T: A | B> { v: T  invariant need(self.v) }`（`inv.jn`）报 2 条 `E0515_TRAIT_BOUND_UNSATISFIED`（“`need` 的泛型实参 `T` 不满足形参 `U: Tr` 约束”）；同样的调用写在 `fn g<T: A | B>(x: T) -> bool { return need(x) }`（`fnv.jn`）和 `impl<T: A | B> W<T> { fn ok(self) -> bool { return need(self.v) } }`（`impl.jn`）里零诊断。对照 `invbad.jn`（候选里有不实现 `Tr` 的 `C`）与 `fnbad.jn` 都正确报 `E0515`。结论：`invariant` 里的类型集候选被当成“不满足”，是失败关闭的误拒（Minor），与拆分无关；**本次不修**，交验收线登记台账，作为后续依据。
2. **`compiler/tools/state_scan.ts:153,:229` 在原生 Windows Node 下的路径分隔符不匹配：** `listTs` 用 `node:path` 的 `join` 生成反斜杠路径（`F:\...`），而 TypeScript `program.getSourceFiles()` 的 `sf.fileName` 为正斜杠（`F:/...`），导致 `files.includes(sf.fileName)` 在 Windows 原生环境下恒假、扫出 0 项（Linux 远程会话机无此问题）。本次不改工具代码，仅记录备查；**编码阶段的全部门禁在 Linux 环境跑**（附录 A `m6`，见 §6 通用单段门禁的运行环境）。

### 8.2 待裁定项（一次列完）

| 编号 | 待裁定问题 | 候选选项 | 建议与理由 |
| :--- | :--- | :--- | :--- |
| **`R1`**（用户 2026-11-19 取 A） | 核心定型（`synth`/`sigOf`）与双向核对（`check`/`stmtCheck`）的拆分粒度 | **A（推荐）：** `call_sig.ts`（~846 行）与 `synth.ts`（~684 行）拆开（保留全图唯一一对 ESM 函数提升互递归）；`check` 与 `stmtCheck` 合留在 `check.ts`（~1,852 行，与 `synth.ts` 单向无环）。<br/>**B：** 在 A 基础上再将 `stmtCheck` / `blockLits` 从 `check.ts` 拆为 `stmt_check.ts`（`check.ts` ~1,440 行 ↔ `stmt_check.ts` ~410 行，全图共两对互递归）。<br/>**C：** 将 `call_sig` 与 `synth` 也合为单文件 `synth.ts`（~1,540 行），使全套 18 个文件 **100% 纯 DAG 零环**。 | **建议 A**：所有模块均控制在 1,900 行以内（不到 `gen.ts` 3,789 行的一半），“调用签名 / 表达式定型 / 双向核对”三者边界最清晰，且跨文件互递归压缩到唯一一处 `sigOf ↔ synth`。 |
| **`R2`**（用户 2026-11-19 取 A） | 上下文对象 `DeclCheckCtx` 的形态 | **A（推荐）：** 单根 `interface DeclCheckCtx`，内分 `{ in, ledger, state, cache }` 四个只读子对象（总叶字段 ≤32，不用 `class private` 字段）。<br/>**B：** 单层扁平对象（30 个字段直接平铺在 `dc` 顶层）。<br/>**C：** 不建根对象，按子系统把 `(inCtx, ledger, state)` 作为多个独立形参在 200+ 个函数间传递。 | **建议 A**：单参 `dc` 保持函数签名精简；四分组把“只读输入 / 受 `probeGuard` 审计的效应账本 / 栈式状态 / 幂等缓存”在类型层隔离，既防杂物袋化，又保持 `patch_census` 的 `K = 0`。 |
| **`R3`**（用户 2026-11-19 取 A） | 是否在第 1 段同步扩展 `docs/tests/patch_census.py` 扫描 `verify/decl_check/*.ts` | **A（推荐）：** 第 1 段同批修改 `patch_census.py`，当 `src/verify/decl_check/` 存在时自动将其下全部 `.ts` 纳入统计。<br/>**B：** 不改 `patch_census.py`。 | **建议 A**：不改会导致搬出代码脱离补丁普查视野、统计失真；改后每段 `**合计**` 行可直接作为 `S/T/R/W/K/G` 零增量守恒门禁。 |
| **`R4`**（用户 2026-11-19 取 A） | 编码任务的分段提交粒度 | **A（推荐）：** 按 §6 分 **5 段**提交（顶层 → 上下文+CTFE/约束 → 字面量/兼容/算符 → 调用/定型/可证性/模式 → 核对核心/声明规则/架构图纸），每段独立过 `impact_scan` 零差异与 `regress`。<br/>**B：** 合并为 **3 段**提交（第 1 段顶层、第 2 段上下文+下中层、第 3 段定型+核对+收尾）。 | **建议 A**：每段搬迁约 1,100～2,600 行，单批 diff 聚焦、评审成本低，且符合 SOP §6 第 8 条按子段跨会话交接的节奏。 |


---

## 附录 A：第 1 轮评审（`claude-acceptance`，2026-11-18）

- **评审基准：** 分支 `decl-split` = `4735f696`。设计卡 `85018f35`、日志 `0e5db058`；`compiler/` 与 `e97a8c34` 相同。核对在 `git archive e97a8c34` 导出副本上进行，环境为 Linux。

### A.0 结论：**小修后通过**

方向、结构判断和现状断言都成立，可以作为编码依据。只有 1 项 `M`：需要补“机械等价”的验证手段与改写机制。另有 6 项 `m`。都是补写内容，不改结构。修完由验收线定点核对，不再开第 2 轮全面评审。

**核对结果（全部实测）：**

| 项 | 结果 |
| :--- | :--- |
| §1.2 计数脚本 | 在导出副本上重跑，输出与卡中**逐字相同**（`:1586-9800`，8,215 行，255 个定义） |
| §2.1 闭包审计脚本（54 项） | 在导出副本上重跑，55 行输出与卡中**逐字相同** |
| `synth` → `check` 无反向边（§3.1） | 在 `:4553`～`:5990`（`synth` 侧全部函数）中 `grep` 调用 `check` / `checkRules` / `checkRulesAt` / `stmtCheck` / `checkArgs` / `checkNode` / `checkIndexExpr` 的语句，**0 处**。断言属实 |
| 卡中引用的规则与工具位置 | SOP §6 第 8 条、`git_commit.md` §2、架构图纸 §5“坑 7”、`patch_census.py` 的 `FILES` 与 `FIELD`（K 列）、`state_scan.ts` 的 `declaredReadonly`、`state_reset.ts:56` 都存在，内容与卡中说法一致 |
| §4.1 导出符号消费点 | 与 `git grep` 结果一致；58 个诊断码常量在外部无引用 |
| 文件顶层容器 | 顶层的 `FLOATS`、`SCALARS`、`TYPE_KINDS`、`EXPR_KINDS`、`ALLOWED_OPERATORS`、`BINARY_ARITH_BIT_OPS`、`INT_BYTES`、`INT_RANGES`、`FIX` 全文没有任何改写（`.add` / `.set` / 下标赋值为 0），确属只读常量；但它们的类型标注不是 `Readonly*`，见 `m3` |
| 真结构方案（SOP §4.1 第 7 条） | 成立：按职责拆分；共享状态收进一个分组的上下文对象；禁止转发层、重复定义和桥接，且有 `grep` / AST 判据；跨文件互递归只剩 `sigOf` ↔ `synth` 一对，并说明了初始化安全 |

### A.1 意见

| 编号 | 意见 | 依据 |
| :--- | :--- | :--- |
| `M1` | **补“机械等价”的验证手段与改写机制。** 函数搬出闭包后，每个都要显式接收 `dc`。实测 `checkDeclRules` 内 210 个内部函数约有 **1,883 处调用点**，第 2 段还要把 29 项共享绑定一次改成 `dc.*`。门禁 `impact_scan` 和 `regress` 只能证明“语料上的诊断不变”，没有语料覆盖的路径若改错了逻辑，它们看不出来；验收线也无法逐行审几千行搬迁。v2 要写明三件事：(a) 改写怎么做：用脚本或 codemod（建议基于 TypeScript AST，与 §2.1 的审计脚本同一套），不手改；(b) **每段附一个等价性核对脚本**：对每个搬迁的函数，把新旧函数体规范化（去掉允许的改写：闭包变量 → `dc.字段`、新增的 `dc` 形参与实参、`import` 头）后逐字比较，输出“相同 N / 不同 0”，不同的逐条列出并说明；(c) 把这个脚本列进 §6 的通用单段门禁和 §7 的防线清单 | 调用点数为验收线在导出副本上按函数名计数；SOP §4.2“设计卡必须有……防线清单” |
| `m1` | 模块名 `decl_check/index.ts` 容易被误认为目录的聚合出口（barrel），而本卡又明令禁止转发层。建议改名，例如 `decl_index.ts` | — |
| `m2` | `unprovable.ts` 同时装了 `checkMethodOrAssocCall`、`checkFieldAccess`（成员访问判定）和 `probeGuard` / `probeExprs`（探阶段基础设施），职责混杂。建议拆为成员访问与探阶段两组，或在 §3.2 写明合在一起的理由 | §3.3 `unprovable.ts` 一行 |
| `m3` | 文件顶层的 `FLOATS`、`SCALARS` 等 `new Set` / `Record` 常量没有 `Readonly*` 标注（见 A.0 表）。§2.1 的审计脚本按启发式只收了 3 项顶层状态，这些容器没进清单。它们确实从不被改写，但搬到新模块时，FC-3 应同样要求补 `ReadonlySet` / `Readonly` 标注，并在 §2.3 第 III 组列出它们的归属 | 验收线 `grep` |
| `m4` | §8.1 第 1 条（`StructDecl` 不变式检查只切换 `ctx`、不切换 `activeCandidateSets`）目前是读代码得出的推断，没有探针。编码第 2 段把它们都并进 `dc.state` 时容易被“顺手对齐”，所以要在 FC-6 里写明“保持原样不对齐”，并补一个探针确认现状，作为后续台账依据 | 交接单：“发现的问题只登记” |
| `m5` | §6 第 5 段的 `fuzz --seed 20261118` 是用过的种子，换一个新种子 | — |
| `m6` | 起草环境是 Windows（§8.1 第 2 条提到的 `F:\`），`state_scan` 在 Windows 下会扫出 0 项。要写明**编码阶段的门禁必须在 Linux 环境跑**，否则 E37 形同虚设 | §8.1 第 2 条 |

### A.2 待裁定 `R1`～`R4`

都同意卡中的建议 A：

- `R1`：`call_sig.ts` 与 `synth.ts` 拆开，`check` 与 `stmtCheck` 合在一处；
- `R2`：四分组单根上下文对象；
- `R3`：第 1 段同批扩展 `patch_census.py`；
- `R4`：分 5 段提交。

### A.3 流程备注

本分支上验收线的提交 `b7145cf4`（MEMORY 修正）被改写成了 `4735f696`：内容相同，但哈希变了，说明起草方对分支做过变基。今后不要改写其他线已经提交的历史，需要整理时先告诉用户。


---

## 附录 B：第 0 步补写对账与换基准记录（`claude-code`，2026-11-19）

- **基准：** 起点 `0caf49ce`（分支 `fix-1118`，`compiler/` 树即编码起点）。环境：`Linux 7.0.0-43-generic aarch64`、`node v26.12.1`、`tsc 5.9.2`。
- **范围：** 本附录对账附录 A 的 `M1`、`m1`～`m6` 与交接单“换基准重测”一条；附录 A 原文不改。第 0 步只改文档，不碰 `compiler/`。

### B.1 对账表

| 附录 A | 补写在哪 | 结论 |
| :--- | :--- | :--- |
| `M1` | §6.0（改写机制、等价性核对脚本、门禁位置）；§6 通用单段门禁第 5 条；§7 `FC-10` | 脚本名定为 `tools/decl_split.ts`（codemod）、`tools/decl_split_manifest.ts`（归属清单）、`tools/decl_split_equiv.ts`（等价性核对），第 1 段随代码提交；本步只写规格，不预先写脚本 |
| `m1` | `index.ts` 改名 `decl_index.ts`：§3.2 表第 4 行、§3.3、§3.4、§4、§5、§6 全文同步 | 已完成；`decl_check/index` 在正文（不含附录 A 原文）为 0 处，`index.ts` 仅在说明改名处出现 |
| `m2` | §3.2 / §3.3 / §3.4：`unprovable.ts` 拆为 `unprovable.ts`（7 项）、`probe_guard.ts`（4 项）、`member_access.ts`（2 项） | 选“拆”。在 `0caf49ce` 上用调用图验证：成员访问只向下依赖（含 `unprovable.ts` 的 `unresolvedHost`），探阶段基础设施只依赖 `synth.ts` 的 `probeType`，三者之间无环；加上新增两个文件后层序为 19 层，上行边仍只有 `call_sig → synth` |
| `m3` | §2.3 新增第 III′ 组（9 项顶层只读容器，第 1 段更正：`FIX` 已是 `as const`，原写 10 项）；§7 `FC-3` 扩到这 9 项并要求不改键类型 | `0caf49ce` 上逐项实测改写命中均为 0 |
| `m4` | §7 `FC-6`（保持原样、不顺手对齐）；§8.1 第 1 条（探针实测）；探针目录 `docs/design/archive/v0.2-acceptance-probes/2026-11-19_decl_split_probes/` | 不对称可观测：`invariant need(self.v)` 在 `T: A | B` 下误报 `E0515`，`fn` / `impl` 里同样写法零诊断；本次不修，建议验收线登记台账（失败关闭的误拒，Minor） |
| `m5` | §6 第 5 段的 `fuzz` 种子改 `20262611`（`docs` 与 `compiler` 全文无此种子） | 已完成 |
| `m6` | §6 通用单段门禁“运行环境”；§8.1 第 2 条补一句；上面写明本步环境 | 已完成 |
| 换基准重测 | 卷首基准；§0、§1.1、§1.2、§2.1 输出原样重贴；§2.3、§3.1～§3.3、§4.1、§5.1、§6、§7、§8.1 的行号与计数 | 见 B.2 |

### B.2 换基准重测结果

- **行号：** 按 `git diff -U0 e97a8c34 0caf49ce -- compiler/src/verify/decl_check.ts`（25 个差异块）把正文全部 `:行号` 与 `<main:起-止>` 逐个映射到新基准，再用 AST 校验：每个 `名字 (:起–:止)` 条目的起止行与 AST 一致，12 个 `<main:起-止>` 执行块与 AST 的 20 段执行语句一致（映射后不一致的为 0 处）。带文件名前缀的外部引用（`gen.ts:52`、`state_scan.ts:84` 等）与附录 A 原文不动。
- **总量：** `decl_check.ts` 10,154 → 10,281 行；`checkDeclRules` `:1588`–`:9927`（8,340 行），定义 255 → 258（`fnDecl` 62 → 65），执行块仍 20 段；内部函数 210 → 213；顶层诊断码常量 59 → 60。
- **共享绑定：** §2.1 脚本在新基准上仍是 **54 项**；与 v1 逐项对照，**没有新增、没有消失**，只有行号后移。新增的 3 个内部函数 `derefOf`（P-28）、`warnDiscardedDeref`（P-28）、`showElem`（P-27）不引入新共享状态，所以 §2.3 第 II / III / IV 组不增行。
- **新增符号归属：** `W0305` → `codes.ts`；`showElem` → `ctfe.ts`（与 `showType` 成环）；`derefOf` → `compat.ts`（与 `reportHeapUnbox` 同属“显式 / 隐式脱壳”判定，调用方 `synthRaw`、`lvalueType`、`checkRulesAt`、赋值路径段都在其上层）；`warnDiscardedDeref` → `check.ts`（只被表达式语句、块尾、匹配臂三处调用，都在 `check.ts` 内）。
- **SCC：** 脚本在 `e97a8c34` 上复现 v1 的 210 / 176 / 7（环大小 2,5,2,2,2,19,9）；新基准 213 / 178 / 8，多出的环是 `showType` ↔ `showElem`（同属 `ctfe.ts`）。**`synth` 到 `check` 仍无调用边**，`call_sig → synth` 仍是唯一上行边（`sigOf`、`genericArityOf`、`calleeDeclOf`、`iterCallInfo`、`containsIterCall`、`userCallee`）。
- **`patch_census`：** `decl_check.ts` 现为 `5 / 3 / 4 / 143 / 34 / 0 / 6`（v1 的 R=140，多出的 3 处是 P-28 注释里的附录 C 裁定编号 `R1`、`R2`×2，不是修复轮次）；按目标模块的逐行模拟见 §5.1，合计守恒。
- **导出：** 现行 69 个 `export`（59 码 + 10 个符号），外部消费点与 v1 完全相同，§4.2 改写表只改 `probeInvariantCheck` 的目标文件名与码常量个数。
- **调用点：** 脚本统计 `checkDeclRules` 内对内部函数的直接调用点 1,673 处（`e97a8c34` 上 1,639 处）。

### B.3 需要验收线 / 用户知道的一处偏差

交接单“完成标准”写“相对 `e97a8c34` 的 `impact_scan` 零差异”，同一份交接单又说“拆分的基准改为开工时 `fix-1118` 的最新提交”。两处不能同时成立：`e97a8c34` 之后主线三单已使 `docs/tests/` 历史探针目录里有预期的诊断变化（P-28 的 2 个新增接受、2 处重复 `E0348` 消失等）。本卡按后者执行：**终点对照用 `0caf49ce`**（§6 第 5 段、§7 `FC-7`），请验收线确认。

### B.4 调用图与 SCC 脚本（复现 §3.1、§6.0 的计数）

在 `compiler/` 目录下运行 `node --input-type=module - src/verify/decl_check.ts < call_graph.mjs`（把下面第一段存成 `call_graph.mjs`）。输出一行 JSON：`callSites`（直接调用点数）与 `owners`（每个顶层 / 闭包内部定义与执行块：`label`、`kind`、`scope`、起止行、`refs`）。

```js
import { createRequire } from "node:module";
import { join } from "node:path";
const ts = createRequire(join(process.cwd(), "package.json"))("typescript");
const file = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(process.cwd(), "src/verify/decl_check.ts");
const prog = ts.createProgram([file], { target: ts.ScriptTarget.ES2024, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: true });
const checker = prog.getTypeChecker();
const sf = prog.getSourceFile(file);
const ln = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;
const fnDecl = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === "checkDeclRules");
// owners: every function-like definition (top-level or inner), plus <main:..> statements, plus non-function consts (as nodes too)
const owners = []; const symOwner = new Map();
const add = (label, node, nameNode, kind, scope) => { const o = { label, node, kind, scope, s: ln(node.getStart(sf)), e: ln(node.getEnd()), calls: new Map(), refs: new Set() }; owners.push(o); if (nameNode) { const sym = checker.getSymbolAtLocation(nameNode); if (sym) symOwner.set(sym, o); } return o; };
const regStmt = (st, scope) => {
  if (ts.isFunctionDeclaration(st) && st.name) add(st.name.text, st, st.name, "fn", scope);
  else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) { if (!ts.isIdentifier(d.name)) continue; const isFn = d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)); add(d.name.text, d, d.name, isFn ? "fn" : "val", scope); }
  else if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) { /* types: skip */ }
  else if (scope === "in") add("<main:" + ln(st.getStart(sf)) + "-" + ln(st.getEnd()) + ">", st, null, "main", scope);
};
for (const st of sf.statements) { if (st === fnDecl) { for (const s2 of fnDecl.body.statements) regStmt(s2, "in"); add("checkDeclRules", fnDecl, fnDecl.name, "fn", "top-shell"); } else regStmt(st, "top"); }
// call counting
let callSites = 0;
for (const o of owners) {
  if (o.label === "checkDeclRules") continue;
  const root = ts.isVariableDeclaration(o.node) ? o.node.initializer : o.node;
  if (!root) continue;
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isDecl = ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isParameter(p)) && p.name === n) || (ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertySignature(p) && p.name === n);
      if (!isDecl) {
        let sym = checker.getSymbolAtLocation(n);
        if (ts.isShorthandPropertyAssignment(p)) sym = checker.getShorthandAssignmentValueSymbol(p);
        const t = sym ? symOwner.get(sym) : undefined;
        if (t && t !== o) { o.refs.add(t.label); if (ts.isCallExpression(p) && p.expression === n && t.scope === "in" && t.kind === "fn") callSites++; }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(root);
}
console.log(JSON.stringify({ callSites, owners: owners.map((o) => ({ label: o.label, kind: o.kind, scope: o.scope, s: o.s, e: o.e, refs: [...o.refs] })) }));
```

强连通分量（Tarjan）：

```js
function tarjan(nodes, edges) { // edges: Map<label, Set<label>>
  let idx = 0; const st = [], on = new Set(), ix = new Map(), low = new Map(), sccs = [];
  const sc = (v) => {
    ix.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!ix.has(w)) { sc(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w)));
    }
    if (low.get(v) === ix.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); sccs.push(c); }
  };
  for (const v of nodes) if (!ix.has(v)) sc(v);
  return sccs;
}
// 用法：把 call_graph.mjs 的 JSON 里 scope==="in" && kind==="fn" 的 label 作节点，refs 里同样集合内的作边，
// 非平凡 SCC = 节点数 > 1 的分量；在 e97a8c34 的 decl_check.ts 上得 210 个函数 / 176 个 SCC / 7 个环（大小 2,5,2,2,2,19,9），
// 在 0caf49ce 上得 213 / 178 / 8（多一个 showType↔showElem，大小 2）。
```
