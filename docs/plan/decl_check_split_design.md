# 结构设计卡：`verify/decl_check.ts` 按职责拆分与闭包状态显式化

- **任务 ID：** [`T-20261118-decl-check-split-design`](../handoff/T-20261118-decl-check-split-design.md)（只写设计，不改代码；评审通过并经用户确认后再派编码）
- **起草 / 评审：** `antigravity` 起草 v1；交 `claude-acceptance` 对照 `HEAD` 独立评审（[实施 SOP](../rules/implementation_sop.md) §4.2）
- **分支与基准提交：** 分支 `decl-split`，起点 `7a426fc5`（接在 `fix-1118` 三单验收提交 `e97a8c34` 之后，`git diff --stat e97a8c34 HEAD -- compiler` 为空）。**本卡全部 `文件:行号` 与实测输出均取自 `e97a8c34`（= `7a426fc5` 的 `compiler/` 树）**
- **合规依据：** [实施 SOP](../rules/implementation_sop.md) §4.1 第 4、7 条（补丁指标与真结构方案判据）、§4.2（结构设计卡四项必含内容）、§5 G4、§6 第 8 条；[编译器架构图纸](../rules/compiler_architecture_guide.md) §1、§2、§5；[`lessons.md`](../rules/lessons.md) 第 13 条；[`git_commit.md`](../rules/git_commit.md) §2
- **状态：** v1 草案；第 1 轮评审（`claude-acceptance`，附录 A）结论：**小修后通过**（1 项 `M`、6 项 `m`，补写后由验收线定点核对）
- **用户裁定：** §8.2 的 `R1`～`R4` 用户 2026-11-19 均按建议取 A；附录 A 的补写交实施方 `claude-code` 作为编码第 0 步（[`T-20261119-decl-check-split-impl`](../handoff/T-20261119-decl-check-split-impl.md)）

---

## 0. 问题与目标一句话

`compiler/src/verify/decl_check.ts` 已膨胀至 **10,154 行（583,585 字节）**，其中单个函数 `checkDeclRules`（`:1586`–`:9800`，8,215 行）以大闭包形态包裹了 **255 个内部 `const` / `function` / `let` 定义**和 **20 段主流程执行块**，共享数十个闭包绑定，导致定位一条规则需跨数千行追闭包状态、并行任务被迫串行、同类规则边界模糊易散落多份（如刚收口的[用户算符调用统一判定](./user_op_call_unification_design.md) `:15`–`:28`）。

**目标结构：** 在**行为 100% 不变（每段 `impact_scan` 四类差异全为 0、`regress` 全绿）**的前提下：
1. 把 `checkDeclRules` 内真正跨模块共享的状态收敛为一个显式、分四组且带字段上限的上下文对象 `DeclCheckCtx`（`in` / `ledger` / `state` / `cache`），单模块局部表留在模块内，编译期常量提升为只读顶层常量；
2. 按语义职责将 `decl_check.ts` 拆分为 `verify/decl_check/` 下的 **16 个高内聚子模块 + 1 个薄编排入口 `verify/decl_check.ts`**（不留任何 `export ... from` 转发层、不留重复定义、不建双向同步桥接、不新增未登记模块级可变状态）；
3. 经 TypeScript AST 强连通分量（Tarjan SCC）实测证明：**`synth` 与 `check` 之间实为单向依赖（`check → synth`，无反向边）**，全套 17 个文件中 15 个构成严格有向无环图（DAG），仅 `call_sig.ts ↔ synth.ts`（`sigOf ↔ synth`）保留唯一一对语言级互递归（ESM 函数声明提升，加载期零求值）。

---

## 1. 基准与现状断言（SOP §4.2 第 1 项）

### 1.1 基准哈希、文件规模、变更频次与基线门禁

在仓库根执行以下命令：

```bash
git rev-parse --short HEAD && git rev-parse --short e97a8c34 \
  && git diff --stat e97a8c34 HEAD -- compiler \
  && wc -l -c compiler/src/verify/decl_check.ts compiler/src/backend/js/gen.ts \
  && git log --oneline --since="2026-11-01" -- compiler/src/verify/decl_check.ts | wc -l \
  && python3 docs/tests/patch_census.py compiler \
  && (cd compiler && node tools/check_perf_guard.ts)
```

原样输出：

```text
7a426fc5
e97a8c34
 10154 583585 compiler/src/verify/decl_check.ts
  3789 185414 compiler/src/backend/js/gen.ts
 13943 768999 total
158
| 文件 | S | F | T | R | W | K | G |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| `../runtime/jrt.ts` | 0 | 0 | 0 | 58 | 0 | 4 | 0 |
| `backend/js/gen.ts` | 9 | 4 | 0 | 54 | 12 | 10 | 1 |
| `core/lower.ts` | 2 | 1 | 0 | 0 | 1 | 0 | 1 |
| `resolve/resolver.ts` | 3 | 2 | 0 | 0 | 7 | 0 | 0 |
| `sema/type_id.ts` | 0 | 0 | 0 | 0 | 5 | 0 | 0 |
| `verify/borrow_cfg/build.ts` | 12 | 1 | 1 | 2 | 14 | 0 | 1 |
| `verify/borrow_cfg/types.ts` | 2 | 1 | 0 | 1 | 9 | 0 | 0 |
| `verify/bounds_prover.ts` | 3 | 2 | 0 | 0 | 6 | 0 | 0 |
| `verify/decl_check.ts` | 5 | 3 | 4 | 140 | 34 | 0 | 6 |
| `verify/effect_inferencer.ts` | 1 | 1 | 0 | 1 | 4 | 0 | 0 |
| `verify/ownership_checker.ts` | 14 | 6 | 1 | 11 | 11 | 22 | 0 |
| **合计** | 51 | 21 | 6 | 267 | 103 | 36 | 9 |
ok   opt16 0.40 秒（阈值 3 秒）
ok   add500 0.65 秒（阈值 2 秒）
ok   meth400 1.38 秒（阈值 5 秒）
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
checkDeclRules: :1586-9800 (8215 lines), params=6
{"constVal":37,"constFn":148,"letVar":8,"letFn":0,"fnDecl":62,"typeAlias":1,"iface":2,"execStmt":20,"totalConstFnLet":255}
```

现状结构三段切面：
- `:1`–`:1584`：import（`:26`–`:79`）、顶层钩子与诊断码表（`:85`–`:222`）、声明索引 `buildIndex` 与 `impl` 模式匹配（`:225`–`:1318`）、类型与字面量纯工具（`:1323`–`:1517`）、包级重叠检查 `checkPackageImplOverlap`（`:1526`–`:1584`）。
- `:1586`–`:9800`：`checkDeclRules` 单函数闭包（6 个形参；255 个 `const`/`function`/`let`：其中 210 个内部函数 `148 constFn + 62 fnDecl`，0 个 `letFn`，37 个非函数 `const`，8 个 `let`；另有 1 个 `type`、2 个 `interface`、20 段直接执行语句）。
- `:9806`–`:10154`：文件底部已经是顶层定义的 `keyOf`（`:9807`）、`checkTraitImpl` 及其关系域蕴含辅助（`:9817`–`:10052`）、`checkErrorDecl`（`:10054`–`:10154`）。

---

## 2. 闭包状态清单与上下文对象设计（本卡核心）

### 2.1 查全方法与可复现 AST 符号级审计脚本

**为什么不用缩进正则：** `checkDeclRules` 内大量内部函数形参使用了与外层同名的局部标识符（如 `ctx`、`d`、`t`、`e`、`m`、`env`），且存在对象字面量简写属性与多行链式调用（`notes.callInst.set(...)`），纯文本/缩进扫描既会因同名遮蔽误报，也会漏掉简写属性引用。

**查全方法：** 使用 `typescript` 编译器语义层（`ts.createProgram` + `TypeChecker`）：
1. 收集两类目标符号，合计 **54 项**（零遗漏）：
   - 文件顶层状态/钩子对象 **3 项**（`:85` `tyWriteAudit`、`:91` `probeInvariantCheck`、`:93` `typedCore`；文件顶层其余声明均为纯函数、类型或编译期常量）；
   - `checkDeclRules` 的全部 **6 个形参** + 函数体直接子语句中的全部 **37 个非函数 `const`** + 全部 **8 个 `let`**（§1.2 已核实 `letFn = 0`，无函数指针型可变绑定）。
2. 遍历 `checkDeclRules` 体内全部 210 个内部函数与 20 段主流程语句（标记为 `<main:起-止>`），经 `checker.getSymbolAtLocation` 与 `getShorthandAssignmentValueSymbol` 精确消解每个标识符引用，按三类归档：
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

原样输出（55 行，未删改任何一行）：

```text
:85	mod-state	tyWriteAudit	w=[]	m=[]	r=[synthSettled:4832]
:91	mod-state	probeInvariantCheck	w=[]	m=[]	r=[check:8750,<main:9797-9797>:9797]
:93	mod-state	typedCore	w=[]	m=[<main:1598-1598>:1598]	r=[]
:1587	param	file	w=[]	m=[]	r=[<main:1598-1598>:1598,idx:1604,curModKey:1606,<main:1741-1770>:1760,<main:2260-2268>:2261,<main:2260-2268>:2265,<main:2260-2268>:2267,<main:2272-2289>:2272,<main:2856-2856>:2856,<main:2870-2884>:2870,<main:2887-2895>:2887,probeExprs:4979,anyTypeParamNames:6035,<main:6714-6728>:6714,moduleGated:6967,moduleGated:6968,<main:9406-9677>:9406,<main:9714-9750>:9746,<main:9755-9793>:9792]
:1588	param	blueprints	w=[]	m=[]	r=[idx:1604,anyTypeParamNames:6035,<main:6714-6728>:6714]
:1589	param	fileStem	w=[]	m=[]	r=[<main:2260-2268>:2262,<main:2260-2268>:2263,<main:2260-2268>:2264,<main:2260-2268>:2265]
:1590	param	priorDiags	w=[]	m=[]	r=[isExternalType:6077,errReportedAt:6960]
:1592	param	declRefs	w=[]	m=[]	r=[checkFieldAccess:4276,synthRaw:5192,onResolvedModule:6734,modFnOf:6742,hostNameOf:6754]
:1594	param	pkgLabels	w=[]	m=[]	r=[idx:1604]
:1596	const	out	w=[]	m=[diag:1626]	r=[diag:1623,probeGuard:4997,errReportedAt:6960,checkRulesAt:7753,checkRulesAt:7777,<main:9799-9799>:9799]
:1600	const	notes	w=[]	m=[putCallInst:1685,putCtorInst:1689]	r=[noteCall:1694,noteCtor:1723,probeGuard:5000,<main:9706-9706>:9706,<main:9707-9707>:9707,<main:9708-9711>:9710,<main:9714-9750>:9722]
:1604	const	idx	w=[]	m=[]	r=[predIx:1611,expandTypeAlias:1735,<main:1741-1770>:1743,<main:1741-1770>:1747,evalConstDeclByKey:1859,evalConstVal:1923,evalConstVal:1938,evalConstVal:1945,evalConstVal:1957,evalConstVal:1960,evalConstVal:1964,<main:2192-2195>:2192,checkErasureLeaf:2251,<main:2272-2289>:2284,extractBounds:2299,satisfiesTrait:2376,satisfiesTrait:2377,satisfiesTrait:2381,satisfiesTrait:2386,satisfiesTrait:2396,satisfiesTrait:2411,satisfiesTrait:2415,satisfiesTrait:2426,computeCandidateSet:2514,computeCandidateSet:2528,implBoundFailures:2634,traitImplFor:2656,checkConstGenericArg:2683,walkTypes:2771,walkTypes:2795,walkTypes:2813,walkTypes:2834,<main:2887-2895>:2891,<main:2915-2922>:2915,variantOf:2959,variantOf:2967,memCallKind:3016,hasUnresolvedTraitBound:3038,findTraitBoundMethod:3047,findTraitBoundOperator:3063,resolveNominalHost:3116,instantiateSig:3312,errorSynthMethod:3352,sigOf:3480,sigOf:3575,sigOf:3644,sigOf:3645,sigOf:3681,sigOf:3690,sigOf:3692,sigOf:3693,sigOf:3771,sigOf:3810,sigOf:3811,sigOf:3826,sigOf:3852,sigOf:3855,sigOf:3856,genericArityOf:3971,genericArityOf:3981,genericArityOf:3983,genericArityOf:3998,errorCmpHint:4013,calleeDeclOf:4032,calleeDeclOf:4036,calleeDeclOf:4041,candidateSupportsMethod:4095,candConstDecl:4099,candConstDecl:4101,checkMethodOrAssocCall:4113,checkMethodOrAssocCall:4114,checkMethodOrAssocCall:4124,checkMethodOrAssocCall:4136,checkMethodOrAssocCall:4139,checkMethodOrAssocCall:4143,checkMethodOrAssocCall:4146,checkMethodOrAssocCall:4147,checkMethodOrAssocCall:4151,checkMethodOrAssocCall:4181,checkMethodOrAssocCall:4191,checkMethodOrAssocCall:4212,checkMethodOrAssocCall:4240,checkMethodOrAssocCall:4246,checkMethodOrAssocCall:4249,checkMethodOrAssocCall:4257,checkFieldAccess:4280,checkFieldAccess:4281,checkFieldAccess:4301,checkFieldAccess:4306,checkFieldAccess:4307,checkFieldAccess:4312,checkFieldAccess:4313,checkFieldAccess:4319,checkFieldAccess:4341,checkFieldAccess:4357,checkFieldAccess:4359,lvalueType:4436,mayBeIterable:4480,mayBeIterable:4483,evalArrayLenExpr:4632,memberTyOf:4717,memberTyOf:4731,synthRaw:5098,synthRaw:5101,synthRaw:5104,synthRaw:5212,synthRaw:5239,synthRaw:5250,synthRaw:5252,synthRaw:5325,synthRaw:5352,checkPattern:5439,isRefutable:5501,bindPattern:5521,bindPattern:5527,bindPattern:5543,checkPatternShape:5608,checkPatternShape:5615,checkPatternShape:5656,checkPatternShape:5668,checkExhaustive:5734,checkExhaustive:5743,checkExhaustive:5752,checkConstruct:5784,checkConstruct:5849,checkConstruct:5855,matchExhaustive:5912,matchExhaustive:5919,isNominal:6004,isNominal:6013,isNominal:6015,resolveTypeName:6066,provablyDistinct:6080,raiseSourceNames:6500,memberVisible:6760,memberVisible:6762,hostVisible:6764,hostVisible:6765,probeRef:6790,probeRef:6791,probeRef:6805,probeRef:6830,probeRef:6834,probeRef:6855,probeRef:6856,typeNameCallee:6974,typeNameCallee:6975,opCallOf:7114,opCallOf:7141,opCallOf:7142,opCallOf:7143,leafCompat:7243,leafCompat:7309,leafCompat:7376,leafCompat:7387,userCallee:7578,checkRulesAt:7715,checkRulesAt:7731,checkRulesAt:7741,checkRulesAt:8115,checkRulesAt:8120,checkRulesAt:8153,checkRulesAt:8181,checkRulesAt:8212,checkRulesAt:8216,checkRulesAt:8350,checkRulesAt:8389,checkRulesAt:8521,checkRulesAt:8522,stmtCheck:8873,<main:9406-9677>:9475,<main:9406-9677>:9495,<main:9406-9677>:9504,<main:9406-9677>:9530,<main:9406-9677>:9545,<main:9406-9677>:9562,<main:9406-9677>:9566,<main:9406-9677>:9585,<main:9406-9677>:9600,<main:9406-9677>:9614,<main:9714-9750>:9715,<main:9755-9793>:9757]
:1606	const	curModKey	w=[]	m=[]	r=[uOf:1607,declTy:1610]
:1611	const	predIx	w=[]	m=[]	r=[evalConstVal:1957,checkErasureLeaf:2231,checkErasureLeaf:2240,satisfiesTrait:2337,walkTypes:2752,checkConstruct:5812,checkRulesAt:7730,checkRulesAt:8153,checkRulesAt:8379,checkRulesAt:8414,operatorShapeError:9255,<main:9406-9677>:9650]
:1782	const	DISCRETE_CONST_SCALARS	w=[]	m=[]	r=[walkTypes:2724]
:1850	const	constValCache	w=[]	m=[evalConstDeclByKey:1871]	r=[evalConstDeclByKey:1858]
:1851	const	reportedConstCycles	w=[]	m=[evalConstDeclByKey:1863]	r=[evalConstDeclByKey:1862,probeGuard:5001]
:2271	const	generics	w=[]	m=[<main:2272-2289>:2275,<main:2272-2289>:2278,<main:2272-2289>:2287]	r=[walkTypes:2801]
:2325	let	activeCandidateSets	w=[walkTypes:2816,walkTypes:2841,checkRulesAt:8454,checkRulesAt:8471,visitFn:9370,visitFn:9382]	m=[]	r=[satisfiesTrait:2345,implBoundFailures:2629,walkTypes:2815,checkRulesAt:8445,visitFn:9360]
:2503	const	INT_SET	w=[]	m=[]	r=[stmtCheck:9040,stmtCheck:9041,stmtCheck:9082,stmtCheck:9115]
:2695	const	seen	w=[]	m=[walkTypes:2704]	r=[walkTypes:2703]
:2886	const	typeIdEntries	w=[]	m=[<main:2887-2895>:2892,checkRulesAt:7742]	r=[probeGuard:4998,<main:9679-9685>:9679]
:2897	const	fnTypeidParams	w=[]	m=[<main:2915-2922>:2920]	r=[checkRulesAt:8125]
:2951	let	ctx	w=[checkRulesAt:8446,checkRulesAt:8470,stmtCheck:9210,stmtCheck:9211,visitFn:9361,visitFn:9381,<main:9406-9677>:9422,<main:9406-9677>:9431,<main:9406-9677>:9671,<main:9406-9677>:9673]	m=[]	r=[notePh:1652,checkErasureLeaf:2248,satisfiesTrait:2337,traitImplFor:2654,hasUnresolvedTraitBound:3035,findTraitBoundMethod:3044,findTraitBoundOperator:3060,unifyForParam:3153,instantiateSig:3231,instantiateSig:3233,instantiateSig:3240,instantiateSig:3320,instantiateSig:3322,instantiateSig:3326,memberCallSig:3405,sigOf:3599,sigOf:3628,sigOf:3710,sigOf:3713,sigOf:3716,sigOf:3728,sigOf:3756,genericArityOf:3991,calleeDeclOf:4040,isTraitValueMethodAllowed:4083,isTraitValueMethodAllowed:4084,isTraitValueMethodAllowed:4085,checkMethodOrAssocCall:4113,checkMethodOrAssocCall:4119,checkMethodOrAssocCall:4120,checkMethodOrAssocCall:4224,checkMethodOrAssocCall:4225,checkFieldAccess:4280,checkFieldAccess:4286,checkFieldAccess:4287,checkFieldAccess:4337,checkFieldAccess:4338,mayBeIterable:4476,evalArrayLenExpr:4632,evalArrayLenExpr:4635,memberTyOf:4713,memberTyOf:4714,synthRaw:5096,synthRaw:5189,synthRaw:5212,synthRaw:5214,synthRaw:5215,checkPatternShape:5574,checkPatternShape:5583,checkPatternShape:5598,checkConstruct:5784,checkConstruct:5791,checkConstruct:5812,unknownTypeName:6087,compatCo:6284,compatCo:6287,typeArgCompat:6338,typeSame:6371,typeSame:6384,typeSame:6385,checkErrorChannel:6486,checkErrorChannel:6490,checkErrorChannel:6492,litRangeCheck:6570,litTargets:6600,badLitCandidate:6606,badLitCandidate:6608,litOpenName:6616,literalCompatCo:6638,literalCompatCo:6653,literalCompatCo:6660,literalCompatCo:6662,literalCompatCo:6669,hostVisible:6764,probeRef:6790,probeRef:6819,probeRef:6820,probeRef:6856,typeNameCallee:6972,opCallOf:7124,opCallOf:7136,fenceRootInfo:7211,leafCompat:7357,noteGenericFnValue:7431,checkBinaryCompat:7550,checkRulesAt:7706,checkRulesAt:7851,checkRulesAt:7927,checkRulesAt:7931,checkRulesAt:7940,checkRulesAt:7941,checkRulesAt:7959,checkRulesAt:8010,checkRulesAt:8016,checkRulesAt:8109,checkRulesAt:8135,checkRulesAt:8144,checkRulesAt:8330,checkRulesAt:8335,checkRulesAt:8379,checkRulesAt:8389,checkRulesAt:8391,checkRulesAt:8393,checkRulesAt:8444,checkRulesAt:8454,checkRulesAt:8541,checkRulesAt:8542,checkRulesAt:8543,checkRulesAt:8564,stmtCheck:8879,stmtCheck:8990,stmtCheck:8991,stmtCheck:8992,stmtCheck:9040,stmtCheck:9041,stmtCheck:9082,stmtCheck:9115,stmtCheck:9209,stmtCheck:9210,visitFn:9359,visitFn:9370,<main:9406-9677>:9421,<main:9406-9677>:9670,<main:9406-9677>:9671]
:3204	let	instUndet	w=[instantiateSig:3343]	m=[]	r=[memberCallSig:3434,sigOf:3499,sigOf:3545,sigOf:3586,sigOf:3610,sigOf:3658,sigOf:3743,sigOf:3795,sigOf:3900,sigOf:3920,probeGuard:5003,probeGuard:5012,probeGuard:5014,noteGenericFnValue:7442,checkRulesAt:8285]
:3206	const	assocAmbig	w=[]	m=[sigOf:3831]	r=[sigOf:3831,probeGuard:5000,reportUnprovable:7010,<main:9708-9711>:9708]
:3208	const	assocOverlap	w=[]	m=[sigOf:3842]	r=[probeGuard:5001,<main:9708-9711>:9709]
:4051	const	NULL_ARG_FIX	w=[]	m=[]	r=[leafCompat:7333,checkArgs:7688]
:4066	const	BUILTIN_HOSTS	w=[]	m=[]	r=[checkMethodOrAssocCall:4135,checkMethodOrAssocCall:4238,checkFieldAccess:4355,hostVisible:6764,typeNameCallee:6973,unaryOp:7199,checkRulesAt:8507,stmtCheck:8911]
:4795	let	settleCover	w=[inSettleExtent:4798,inSettleExtent:4799]	m=[]	r=[inSettleExtent:4797,settleOptChains:4803]
:4966	let	probeAll	w=[probeExprs:4980]	m=[]	r=[probeExprs:4968]
:6024	const	WIDEN	w=[]	m=[]	r=[compatCo:6312]
:6030	const	anyTypeParamNames	w=[]	m=[]	r=[litOpenName:6617]
:6049	const	FORBIDDEN_HEADS	w=[]	m=[]	r=[litOpenName:6615]
:6050	const	STR_NAMES	w=[]	m=[]	r=[mayBeIterable:4483,elemOf:4497,resolveTypeName:6065,compatCo:6306,isScalarLike:6503,literalCompatCo:6679]
:6052	const	SPECIAL_NAMES	w=[]	m=[]	r=[resolveTypeName:6065]
:6055	const	GENERIC_NOMINAL_BUILTINS	w=[]	m=[]	r=[resolveTypeName:6065]
:6119	const	normalize	w=[]	m=[]	r=[compatCo:6145,compatCo:6146,typeSame:6357,typeSame:6358,noteCompat:7062,valueOperand:7086]
:6693	const	DEFERRED_CTORS	w=[]	m=[]	r=[deferredOwnerIn:6772,probeRef:6814]
:6694	const	importedNames	w=[]	m=[<main:6714-6728>:6718,<main:6714-6728>:6719,<main:6714-6728>:6724]	r=[checkConstruct:5857,resolveTypeName:6067,isExternalType:6075,probeRef:6803,probeRef:6810,probeRef:6857,stmtCheck:8971,<main:9406-9677>:9614]
:6696	const	importPathSegs	w=[]	m=[<main:6714-6728>:6720]	r=[unresolvedHost:4383,checkConstruct:5857,probeRef:6803,probeRef:6810,probeRef:6857,stmtCheck:8971]
:6698	const	importCAliases	w=[]	m=[<main:6714-6728>:6725]	r=[extSourceOf:6711]
:6767	let	lastGatedOwner	w=[gatedBy:6768]	m=[]	r=[unresolvedHost:4384,reportUnprovable:7005]
:6952	const	NUMERIC_WANTS	w=[]	m=[]	r=[reportUnprovable:7014,checkBinaryCompat:7510,checkBinaryCompat:7527]
:6966	const	moduleGated	w=[]	m=[]	r=[<main:9688-9692>:9688]
:6969	const	gatedPending	w=[]	m=[unresolvedHost:4384,reportUnprovable:7005]	r=[probeGuard:4999,<main:9688-9692>:9689]
:7047	let	pendingUnprovable	w=[check:8755,check:8759]	m=[]	r=[reportUnprovable:7043,check:8753]
:7091	const	CMP_OPS	w=[]	m=[]	r=[opCallOf:7134,opCallOf:7141]
:7492	const	BIN_ARITH	w=[]	m=[]	r=[checkBinaryCompat:7501]
:7645	let	newStackOperand	w=[checkRulesAt:8427,checkRulesAt:8436]	m=[]	r=[probeGuard:5003,probeGuard:5012,checkRulesAt:8195,checkRulesAt:8425]
:9402	const	seenOperators	w=[]	m=[]	r=[<main:9406-9677>:9601]
:9403	const	seenTraitImpls	w=[]	m=[<main:9406-9677>:9483]	r=[<main:9406-9677>:9480]
:9404	const	seenEqSources	w=[]	m=[<main:9406-9677>:9492,<main:9406-9677>:9606]	r=[<main:9406-9677>:9489,<main:9406-9677>:9603]
:9696	const	undetSeen	w=[]	m=[reportUndet:9701]	r=[reportUndet:9700]
TOTAL=54
```

*补充核对（间接传参改写 2 处，人工读代码补充确认）：*
1. `:9402` `seenOperators`：在 `:9601` 作为实参 `seenOps` 传入 `validateOperatorMethod`，在 `:9328` `seenOps.add(opKey)` 写入（仅限 `:9406`–`:9677` 顶层声明单趟循环使用）；
2. `:1604` `idx`：在 `:2192` `(idx.typeQueryContext as { evalConstInt?: ... }).evalConstInt = ...` 一次性注入常量求值回调（此后全生命周期只读）。

### 2.2 显式上下文对象 `DeclCheckCtx` 的四分组结构与防杂物袋约束

为防止上下文对象退化为什么都往里塞的“杂物袋”，并避免使用 `class` 的 `private` 可变成员触发 `patch_census.py` 的侧信道指标 `K`（`docs/tests/patch_census.py:26`），`DeclCheckCtx` 采用纯 `interface` + 工厂函数 `createDeclCheckCtx`，内部按生命周期与写权限强制分为 **4 个只读子对象**（总叶字段 **30 个**，硬上限 **≤32 个**；待裁定 `R2`）：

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
| `:85` | `tyWriteAudit: { cb: ... \| null }`（E36 写入审计回调槽） | 仅外部工具 `tools/ty_audit.ts:152` 写 | `synthSettled` (`:4832`) | 迁至 `decl_check/synth.ts` 顶层导出（唯一定义处） |
| `:91` | `probeInvariantCheck: { on: boolean }`（探阶段纯性测试开关） | 仅测试 `tests/core/typed_core_tests.ts:267,291,296,304` 写 | `check` (`:8750`)、`<main:9797-9797>` (`:9797`) | 迁至 `decl_check/unprovable.ts` 顶层导出（唯一定义处） |
| `:93` | `typedCore: WeakSet<object>`（已定型 Core 模块标记，已在 `state_reset.ts:56` 豁免登记） | `checkDeclRules` 入口 (`:1598` `.add(file)`) | `backend/js/gen.ts:340` | **留在入口 `verify/decl_check.ts`**（`state_reset.ts:56` 登记键无需改动） |

#### 第 II 组：进入 `DeclCheckCtx` 的跨模块共享绑定（29 项 → 30 个叶字段，其中 `notes` 拆为两张表）

| 位置（`decl_check.ts`） | 原绑定名 | 类型或用途 | 谁写 / 改 | 谁读（摘要，全集见 §2.1 输出） | 拆分后归属字段 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `:1587` | `file` (param) | `ModuleFile`：当前被检 Core 模块 | 无 | 入口、预扫、主遍历、末尾结算、`probeExprs` 等 16 处 | `dc.in.file` |
| `:1588` | `blueprints` (param) | `readonly ModuleFile[]`：配对蓝图与导入闭包声明 | 无 | `buildIndex` (`:1604`)、`anyTypeParamNames` (`:6035`)、导入名收集 (`:6714`) | `dc.in.blueprints` |
| `:1590` | `priorDiags` (param) | `readonly SemaDiagnostic[]`：名字解析先行诊断 | 无 | `isExternalType` (`:6077`)、`errReportedAt` (`:6960`) | `dc.in.priorDiags` |
| `:1592` | `declRefs` (param) | `ReadonlyMap<object, DeclRef>`：模块限定路径解析结果（`D48`） | 无 | `checkFieldAccess`、`synthRaw`、`onResolvedModule`、`modFnOf`、`hostNameOf` | `dc.in.declRefs` |
| `:1604` | `idx` | `DeclIndex`：声明与 `impl` 实体索引 | `:2192` 挂接一次 `evalConstInt` | 全检查器 61 个函数/块只读查询 | `dc.in.idx` |
| `:1606` | `curModKey` | `string`：被检文件模块键 | 无 | `uOf` (`:1607`)、`declTy` (`:1610`) | `dc.in.curModKey` |
| `:1611` | `predIx` | `PredIndex`：类型谓词结构索引 | 无 | `evalConstVal`、`checkErasureLeaf`、`satisfiesTrait`、`walkTypes`、`checkConstruct`、`checkRulesAt`、`operatorShapeError`、`<main:9650>` | `dc.in.predIx` |
| `:6030`–`:6046` | `anyTypeParamNames` | `ReadonlySet<string>`：文件与蓝图内出现过的全部类型形参名 | 构造期 IIFE 一次生成 | `litOpenName` (`:6617`) | `dc.in.anyTypeParamNames` |
| `:6694` | `importedNames` | `Set<string>`：导入可用名集合 | 构造期 `<main:6714-6728>` 一次填充 | `checkConstruct`、`resolveTypeName`、`isExternalType`、`probeRef`、`stmtCheck`、`<main:9614>` | `dc.in.importedNames`（对外暴露 `ReadonlySet`） |
| `:6696` | `importPathSegs` | `Set<string>`：导入路径各段名集合 | 构造期 `<main:6714-6728>` 一次填充 | `unresolvedHost`、`checkConstruct`、`probeRef`、`stmtCheck` | `dc.in.importPathSegs`（对外暴露 `ReadonlySet`） |
| `:6698` | `importCAliases` | `Set<string>`：`import c` 别名集合 | 构造期 `<main:6714-6728>` 一次填充 | `extSourceOf` (`:6711`) | `dc.in.importCAliases`（对外暴露 `ReadonlySet`） |
| `:6966`–`:6968` | `moduleGated` | `boolean`：本模块是否命中 `E0109` 特性门禁 | 无 | `<main:9688-9692>` 结算 `gatedPending` | `dc.in.moduleGated` |
| `:2897` | `fnTypeidParams` | `Map<string, ReadonlySet<string>>`：函数体内作 `typeid(T)` 目标的形参集合 | 构造期 `<main:2915-2922>` 一次扫描 | `checkRulesAt` (`:8125`) | `dc.in.fnTypeidParams`（对外暴露 `ReadonlyMap`） |
| `:1596` | `out` | `SemaDiagnostic[]`：本趟产生的诊断列表 | `diag` (`:1626` 经 `effect`) | `diag` 去重、`probeGuard`、`errReportedAt`、`checkRulesAt` (`:7753,:7777`)、入口返回 | `dc.ledger.out` |
| `:1600`–`:1603` | `notes` | `{ callInst, ctorInst }`：泛型调用/构造多趟归并记账表 | `putCallInst` (`:1685`)、`putCtorInst` (`:1689`)（均经 `effect`） | `noteCall`、`noteCtor`、`probeGuard`、末尾未定形参结算与泛型函数作值扫描 | `dc.ledger.callInst`、`dc.ledger.ctorInst` |
| `:3206` | `assocAmbig` | `Map<Expr, string>`：多候选关联函数待消解表 | `sigOf` (`:3831` 经 `effect`) | `sigOf`、`probeGuard`、`reportUnprovable` (`:7010`)、末尾 `E0518` 结算 (`:9708`) | `dc.ledger.assocAmbig` |
| `:3208` | `assocOverlap` | `Set<Expr>`：已报重叠抑制 `E0518` 的调用节点集 | `sigOf` (`:3842` 经 `effect`) | `probeGuard`、末尾 `E0518` 结算 (`:9709`) | `dc.ledger.assocOverlap` |
| `:2886` | `typeIdEntries` | `TypeIdEntry[]`：`typeid` 指纹碰撞检测条目 | 顶层预登记 (`:2892`)、`checkRulesAt` (`:7742` 经 `effect`) | `probeGuard`、`E0341` 碰撞结算 (`:9679`) | `dc.ledger.typeIdEntries` |
| `:6969` | `gatedPending` | `{ span, where }[]`：延迟域接触挂起队列 | `unresolvedHost` (`:4384`)、`reportUnprovable` (`:7005`)（均经 `effect`） | `probeGuard`、末尾 `E0348` 补报 (`:9689`) | `dc.ledger.gatedPending` |
| `:1851` | `reportedConstCycles` | `Set<string>`：已报 `E0342` 的常量环去重集 | `evalConstDeclByKey` (`:1863` 经 `effect`) | `evalConstDeclByKey` (`:1862`)、`probeGuard` (`:5001`) | `dc.ledger.reportedConstCycles` |
| `:3204` | `instUndet` | `readonly boolean[]`：最近一次 `instantiateSig` 未定槽掩码 | `instantiateSig` (`:3343` 经 `effect`) | `memberCallSig`、`sigOf`、`probeGuard`、`noteGenericFnValue`、`checkRulesAt` | `dc.ledger.instUndet` |
| `:2951` | `ctx` | `FnCtx`：当前函数/闭包/契约/围栏上下文 | `checkRulesAt` (`:8446,:8470`)、`stmtCheck` (`:9210,:9211`)、`visitFn` (`:9361,:9381`)、`<main:9422,:9431,:9671,:9673>` | 44 个函数/块读取 `ret`、`typeParams`、`typeParamSets`、`constParams`、`fences` 等 | `dc.state.ctx` |
| `:2325` | `activeCandidateSets` | `ReadonlyMap<string, CandSet>`：当前活跃候选类型集 | `walkTypes` (`:2816,:2841`)、`checkRulesAt` (`:8454,:8471`)、`visitFn` (`:9370,:9382`) | `satisfiesTrait`、`implBoundFailures`、`walkTypes`、`checkRulesAt`、`visitFn` | `dc.state.activeCandidateSets`（注：与 `ctx.typeParamSets` 在 `:9422` `StructDecl` 不变式处有既有不对称，为保零差异原样独立保留） |
| `:4795` | `settleCover` | `Set<object> \| null`：`inSettleExtent` 动态范围内已去糖节点集（`D107`） | `inSettleExtent` (`:4798,:4799` `try/finally`) | `inSettleExtent` (`:4797`)、`settleOptChains` (`:4803`) | `dc.state.settleCover` |
| `:7047` | `pendingUnprovable` | `{ msg, span }[] \| null`：单趟 `check` 挂起的 `E0348` 队列（`D17`） | `check` (`:8755,:8759` `try/finally`) | `reportUnprovable` (`:7043`)、`check` (`:8753`) | `dc.state.pendingUnprovable` |
| `:7645` | `newStackOperand` | `Expr \| null`：`new stack` 直接操作数动态标记 | `checkRulesAt` (`:8427,:8436`) | `probeGuard` (`:5003,:5012`)、`checkRulesAt` (`:8195,:8425`) | `dc.state.newStackOperand` |
| `:6767` | `lastGatedOwner` | `string`：`probeRef` 最近一次命中的延迟域归属切片标签 | `gatedBy` (`:6768`) | `unresolvedHost` (`:4384`)、`reportUnprovable` (`:7005`) | `dc.state.lastGatedOwner` |
| `:1850` | `constValCache` | `Map<string, ConstVal \| null>`：CTFE 常量声明求值缓存 | `evalConstDeclByKey` (`:1871`) | `evalConstDeclByKey` (`:1858`) | `dc.cache.constValCache` |
| `:4966` | `probeAll` | `Expr[] \| null`：`probeInvariantCheck` 自检用的全文件表达式缓存 | `probeExprs` (`:4980`) | `probeExprs` (`:4968`) | `dc.cache.probeAll` |

#### 第 III 组：提升为所属模块顶层的编译期只读常量（13 项，不进 `DeclCheckCtx`）

全部声明加显式 `ReadonlySet` / `ReadonlyMap` / `Readonly` 类型标注，运行期零改写，通过 `state_scan.ts` 的 `declaredReadonly` 规则（`compiler/tools/state_scan.ts:84`–`:101`）：

| 位置（`decl_check.ts`） | 常量名 | 读者 | 拆分后归属（顶层只读常量） |
| :--- | :--- | :--- | :--- |
| `:1782`–`:1784` | `DISCRETE_CONST_SCALARS` | `walkTypes` (`:2724`) | `decl_check/bounds.ts`（补 `: ReadonlySet<string>`） |
| `:2503` | `INT_SET` | `stmtCheck` (`:9040,:9041,:9082,:9115`) | `decl_check/check.ts`（已是 `: CandSet` = `ReadonlyMap`） |
| `:4051` | `NULL_ARG_FIX` | `leafCompat` (`:7333`)、`checkArgs` (`:7688`) | `decl_check/codes.ts`（`string` 字面量常量） |
| `:4066`–`:4069` | `BUILTIN_HOSTS` | `checkMethodOrAssocCall`、`checkFieldAccess`、`hostVisible`、`typeNameCallee`、`unaryOp`、`checkRulesAt`、`stmtCheck` | `decl_check/type_utils.ts`（补 `: ReadonlySet<string>`） |
| `:6024`–`:6028` | `WIDEN` | `compatCo` (`:6312`) | `decl_check/compat.ts`（已是 `Readonly<Record<...>>`） |
| `:6049` | `FORBIDDEN_HEADS` | `litOpenName` (`:6615`) | `decl_check/literals.ts`（已是 `ReadonlySet<string>`） |
| `:6050` | `STR_NAMES` | `mayBeIterable`、`elemOf`、`resolveTypeName`、`compatCo`、`isScalarLike`、`literalCompatCo` | `decl_check/type_utils.ts`（已是 `ReadonlySet<string>`） |
| `:6052` | `SPECIAL_NAMES` | `resolveTypeName` (`:6065`) | `decl_check/context.ts`（已是 `ReadonlySet<string>`） |
| `:6055` | `GENERIC_NOMINAL_BUILTINS` | `resolveTypeName` (`:6065`) | `decl_check/context.ts`（已是 `ReadonlySet<string>`） |
| `:6693` | `DEFERRED_CTORS` | `deferredOwnerIn` (`:6772`)、`probeRef` (`:6814`) | `decl_check/context.ts`（补 `: ReadonlySet<string>`） |
| `:6952` | `NUMERIC_WANTS` | `reportUnprovable` (`:7014`)、`checkBinaryCompat` (`:7510,:7527`) | `decl_check/type_utils.ts`（已是 `ReadonlySet<string>`） |
| `:7091` | `CMP_OPS` | `opCallOf` (`:7134,:7141`) | `decl_check/operators.ts`（已是 `ReadonlySet<string>`） |
| `:7492` | `BIN_ARITH` | `checkBinaryCompat` (`:7501`) | `decl_check/check.ts`（已是 `ReadonlySet<string>`） |

#### 第 IV 组：收敛为单函数形参或函数内局部变量的非跨模块项（9 项，不进 `DeclCheckCtx`）

| 位置（`decl_check.ts`） | 原绑定名 | 读写范围 | 拆分后处理 |
| :--- | :--- | :--- | :--- |
| `:1589` | `fileStem` (param) | 仅 `<main:2260-2268>` 判 `E0501` 读取 | 直接作形参传给 `decl_rules.ts` 的 `checkModulePairing(dc, fileStem)` |
| `:1594` | `pkgLabels` (param) | 仅 `:1604` `buildIndex([file, ...blueprints], pkgLabels)` 读取 | 直接作形参传给 `createDeclCheckCtx(..., pkgLabels)`，用完不驻留 |
| `:2271` | `generics` | 仅 `<main:2272-2289>` 写入、`walkTypes` (`:2801`) 读取（两者紧邻，中间无其他执行语句） | `decl_check/bounds.ts` 的入口函数 `checkErrorDeclsAndTypeTree(dc)` 内部局部变量 |
| `:2695` | `seen` | 仅 `walkTypes` (`:2703,:2704`) 读写 | `decl_check/bounds.ts` 的 `walkTypes` 内部局部变量 |
| `:6119` | `normalize` | `const normalize = normalizeTy` 函数别名（4 处调用） | 删除冗余别名，4 处直接调用 `normalizeTy(dc, ...)` |
| `:9402` | `seenOperators` | 仅 `<main:9406-9677>` 传给 `validateOperatorMethod` 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9403` | `seenTraitImpls` | 仅 `<main:9406-9677>` (`:9480,:9483`) 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9404` | `seenEqSources` | 仅 `<main:9406-9677>` (`:9489,:9492,:9603,:9606`) 读写 | `decl_check/decl_rules.ts` 的 `checkTopDecls(dc)` 内部局部变量 |
| `:9696` | `undetSeen` | 仅 `reportUndet` (`:9700,:9701`) 读写 | `decl_check/decl_rules.ts` 的 `settleModuleChecks(dc)` 内部局部变量 |

### 2.4 效应关口函数与初始化挂接点（9 个关口 + 1 处挂接）

所有对 AST 节点语义字段（`ty` / `coerce` / `inst` / `ext` / `?.` 原地去糖）与 `dc.ledger` 的写入，继续严格收敛在以下关口函数中（全部接收 `dc: DeclCheckCtx`）：
- `decl_check/context.ts`：`effect` (`:1617`，唯一读取 `probing()` 屏蔽探阶段副作用的出口)、`diag` (`:1621`)、`putCallInst` (`:1684`)、`putCtorInst` (`:1688`)、`noteCall` (`:1692`)、`noteCtor` (`:1721`)、`gatedBy` (`:6768`)、`commitExtOpaque` (`:6982`)；
- `decl_check/ctfe.ts`：`commitTy` (`:4907`)，以及 `initCtfe(dc)` 内对 `dc.in.idx.typeQueryContext.evalConstInt` 的一次性挂接 (`:2192`–`:2195`)。

---

## 3. 模块划分与依赖拓扑

### 3.1 强连通分量（SCC）实测结论：为什么 `synth` 与 `check` 天然单向无环

对 `checkDeclRules` 内全部 **210 个内部函数**构建调用有向图并跑 Tarjan 强连通分量算法，全文件共 176 个 SCC，其中节点数 `> 1` 的非平凡互递归环**只有 7 个**：

1. **CTFE 环（2 函数，同属 `ctfe.ts`）：** `evalConstDeclByKey (:1853)` ↔ `evalConstVal (:1875)`。
2. **Trait 约束与候选集环（5 函数，同属 `bounds.ts`）：** `satisfiesTrait (:2327)` ↔ `computeCandidateSet (:2505)` ↔ `implBoundFailures (:2615)` ↔ `implBoundsOk (:2643)` ↔ `traitImplFor (:2651)`。
3. **类型相等环（2 函数，同属 `compat.ts`）：** `typeSame (:6355)` ↔ `dynTraitSame (:6444)`。
4. **类型兼容环（2 函数，同属 `compat.ts`）：** `compat (:6134)` ↔ `compatCo (:6143)`。
5. **用户算符候选环（2 函数，同属 `operators.ts`）：** `opCallOf (:7108)` ↔ `candOk (:7153)`。
6. **自底向上定型与调用签名环（19 函数，分属 `call_sig.ts ↔ synth.ts`）：** `sigOf (:3459)`、`bindCondEnv (:4553)`、`catchBinderTy (:4568)`、`armScopeEnv (:4576)`、`closureBodyEnv (:4589)`、`blockTailEnv (:4603)`、`shellArmEnv (:4619)`、`classifyOptChain (:4765)`、`rewriteOptChain (:4770)`、`settleOptChains (:4801)`、`synth (:4824)`、`synthSettled (:4827)`、`synthShell (:5031)`、`synthRaw (:5086)`、`bindCond (:5686)`、`matchExhaustive (:5898)`、`exprDiverges (:5946)`、`diverges (:5965)`、`blockDiverges (:5977)`。
7. **自顶向下双向核对与语句环（9 函数，同属 `check.ts`）：** `checkIndexExpr (:7591)`、`checkRules (:7662)`、`checkArgs (:7674)`、`checkRulesAt (:7696)`、`checkShellRules (:8626)`、`blockLits (:8732)`、`check (:8748)`、`checkNode (:8782)`、`stmtCheck (:8823)`。

**关键实测事实：**
- **`synth`（SCC 6）到 `check`（SCC 7）之间没有任何调用边！** `synthShell` 只调用下层的 `compat`（`:5058,:5079`）与同层的 `blockDiverges`（`:5066`），从不回调 `check`、`checkRulesAt` 或 `stmtCheck`；而 `check` / `checkRulesAt` / `stmtCheck` 单向调用 `synth` / `probeType`。因此 **`synth.ts` 与 `check.ts` 天然分层、单向无环**。
- **`instantiateSig` / `memberCallSig` / `opCallOf`（`operators.ts`）也不调用 `synth` 或 `check`！** `memberCallSig` 的 `argTys` 已是惰性闭包 `() => readonly (TypeExpr | null)[]`（`:3392`），因此 `operators.ts` 完整落在 `call_sig.ts` 与 `synth.ts` 之下，无任何循环依赖。

### 3.2 模块总览表（16 个子模块 + 1 个入口文件）

所有新子模块统一放在 `compiler/src/verify/decl_check/` 目录下，入口保留在 `compiler/src/verify/decl_check.ts`。“原代码行数”为搬入定义在 `e97a8c34` 中的精确行数合计（不含拆分后新增的 `import`/`export` 头，实际文件行数见 §6 目标值）：

| 层序 | 模块路径（相对 `compiler/src/verify/`） | 原代码行数 | 核心职责与覆盖诊断码 | 写 `dc` 字段 | 读 `dc` 字段 | 对外导出摘要 |
| ---: | :--- | ---: | :--- | :--- | :--- | :--- |
| 1 | `decl_check/codes.ts` | 123 | 58 个诊断码常量、封闭修复建议表 `FIX` / `FixCode`、`NULL_ARG_FIX` | 无 | 无 | `E0106`..`W0303`、`FIX`、`FixCode`、`NULL_ARG_FIX`（仅供同目录子模块导入） |
| 2 | `decl_check/type_utils.ts` | 450 | 纯类型工具、标量/内建常量集、静态别名展开 `expandAliasWithMap`、`substSelf`、`nestedRefAfterSubst`、`coreToTypeExpr`、`CandSet`、`intLitValue`、`keyOf` | 无 | 无 | **`expandAliasWithMap`**（供 `gen.ts` 及内部）、`substSelf`、`nestedRefAfterSubst`、`keyOf`、`CandSet` 等 |
| 3 | `decl_check/impl_pat.ts` | 285 | P-24 `impl` 实体与目标模式 `ImplPat`、`patOfType`、`matchPat`、`unifyPat`、`serPat`、`implIdOf`、`recvBucketOf` | 无 | 无 | **`ImplPat`、`ImplPatArg`、`patOfType`、`serPat`**（供 `gen.ts` 及内部）、`ImplEntity`、`ImplProvider`、`matchPat`、`unifyPat`、`implIdOf` 等 |
| 4 | `decl_check/index.ts` | 549 | 声明索引 `DeclIndex`、`buildIndex`、唯一提供者选择 `pickProvider`、`implInstOf`、`traitImplMatch`、`inherentProviderFor`、`dropProviderFor`、`explicitEqFor` | 无 | 无 | `DeclIndex`、`VariantInfo`、`buildIndex`、`pickProvider`、`implInstOf`、`traitImplMatch`、`inherentProviderFor`、`dropProviderFor`、`explicitEqFor` |
| 5 | `decl_check/context.ts` | 345 | `DeclCheckCtx` 四分组定义与工厂 `createDeclCheckCtx`；单一效应出口 `effect`/`diag`/`noteCall`/`noteCtor`；模块限定路径（`D48`）与类型名可见性基础查询 | 构造期初始化；关口写 `ledger.out`、`ledger.callInst`、`ledger.ctorInst`、`state.lastGatedOwner` | `in.*`、`ledger.callInst/ctorInst/out`、`state.ctx` | `DeclCheckCtx`、`FnCtx`、`Fence`、`createDeclCheckCtx`、`effect`、`diag`、`noteCall`、`noteCtor`、`uOf`、`declTy`、`expandTypeAlias`、`hostNameOf`、`knownName` 等 |
| 6 | `decl_check/ctfe.ts` | 647 | 别名循环（`E0342`/`E0343`）、CTFE 常量求值与常量声明校验（`E0342`/`E0344`）、数组长度求值、唯一规范化入口 `normalizeTy`、占位类型操作、`commitTy`、`showType` | `cache.constValCache`、`ledger.reportedConstCycles`（经 `effect`）、一次性挂接 `idx.typeQueryContext.evalConstInt` | `cache.constValCache`、`in.file/idx/predIx`、`ledger.reportedConstCycles`、`state.ctx` | `checkAliasCycles`、`initCtfe`、`checkConstDecls`、`evalConstVal`、`evalConstDeclByKey`、`evalArrayLenExpr`、`normalizeTy`、`commitTy`、`showType`、`tyHasOpaque`、`stripOpaque`、`fillOpaque` 等 |
| 7 | `decl_check/bounds.ts` | 763 | 泛型约束与候选类型集（`satisfiesTrait`、`computeCandidateSet`、`implBoundFailures`）、类型树良构 `walkTypes`（`E0304`/`E0305`/`E0340`/`E0343`/`E0515`）、擦除叶子 `checkErasureLeaf`（`E0203`/`E0335`/`E0512`）、错误声明载荷 `checkErrorDecl`（`E0217`/`E0218`） | `state.activeCandidateSets` | `in.file/idx/predIx`、`state.activeCandidateSets/ctx` | `checkErrorDeclsAndTypeTree`、`checkErrorDecl`、`extractBounds`、`extractCandidateSets`、`extractConstParams`、`satisfiesTrait`、`satisfiesOrd`、`satisfiesCandidateSet`、`implBoundFailures`、`checkErasureLeaf`、`findTraitBoundMethod`、`findTraitBoundOperator`、`hasUnresolvedTraitBound`、`substCand` |
| 8 | `decl_check/literals.ts` | 220 | 字面量家族、数值范围与浮点精度（`E0312`/`E0313`）、目标兼容 `literalCompat`、纯字面量判定与自然型 `literalOnly`/`literalValued`/`literalNaturalType`/`literalTyOf` | 无 | `in.anyTypeParamNames`、`state.ctx` | `literalFamily`、`literalCompat`、`literalCompatCo`、`litRangeCheck`、`negLitRangeCheck`、`badLitCandidate`、`inferLiteralTargetType`、`literalTyOf`、`literalOnly`、`literalValued`、`literalNaturalType`、`scalarLiteralOnly` |
| 9 | `decl_check/compat.ts` | 373 | 类型兼容与相等（`compat`/`compatCo`/`typeSame`）、隐式脱壳拦截 `reportHeapUnbox`（`E0216`）、错误通道核对 `checkErrorChannel`、`noteCompat`、`valueOperand`（`E0345`） | 无（写 `coerce` 经 `effect`） | `in.idx`、`state.ctx` | `compat`、`compatCo`、`typeSame`、`noteCompat`、`reportHeapUnbox`、`valueOperand`、`checkErrorChannel`、`nullableRetOf`、`raiseSourceNames` |
| 10 | `decl_check/operators.ts` | 459 | 泛型签名合一与实例化（`unifyForParam`、`instantiateSig`、`memberCallSig`、`boundMemberSig`）、算符形态校验 `validateOperatorMethod`（`E0112`/`E0317`）、唯一算符解析入口 `opCallOf` / `candOk` / `unaryOp` | `ledger.instUndet`（经 `effect`） | `in.idx/predIx`、`ledger.instUndet`、`state.ctx` | `unifyForParam`、`instantiateSig`、`memberCallSig`、`boundMemberSig`、`opCallOf`、`candOk`、`unaryOp`、`missingOpMsg`、`validateOperatorMethod` |
| 11 | `decl_check/call_sig.ts` | 846 | 六路调用与成员签名推导 `sigOf`、关联函数消歧记账（`E0518`）、左值与位置调用类型 `lvalueType`/`placeCallType`、`iterCallInfo`、`memberTyOf`、`genericArityOf`、`nullArgTypeParamHint` | `ledger.assocAmbig`、`ledger.assocOverlap`（均经 `effect`） | `in.idx`、`ledger.assocAmbig/instUndet`、`state.ctx` | `sigOf`、`genericArityOf`、`nullArgTypeParamHint`、`placeCallType`、`lvalueType`、`iterCallInfo`、`containsIterCall`、`memberTyOf`、`elemOf`、`mayBeIterable`、`userCallee`、`typeNameCallee` 等 |
| 12 | `decl_check/synth.ts` | 684 | `?.` 入口去糖 `settleOptChains`（`D96`/`D107`）、自底向上定型 `synth`/`synthShell`/`synthRaw`、无副作用探测 `probeType`、审计槽 `tyWriteAudit`、壳臂作用域唯一入口 `shellArmEnv`、发散与返回出口 `exprDiverges`/`checkReturnExits`（`E0336`） | `state.settleCover`（`try/finally`；写 `ty` 经 `effect`） | `in.declRefs/idx`、`state.ctx/settleCover` | **`tyWriteAudit`**（供 `tools/ty_audit.ts`）、`synth`、`probeType`、`inSettleExtent`、`settleOptChains`、`assertSettled`、`commitValueTy`、`shellArmEnv`、`closureBodyEnv`、`bindCond`、`bindPattern`、`catchBinderTy`、`blockDiverges`、`checkReturnExits` |
| 13 | `decl_check/unprovable.ts` | 572 | 失败关闭收口 `reportUnprovable` / `probeRef` / `unresolvedHost`（`E0348` 与外部不透明 `<ext_opaque>`）、成员与字段存在性检查 `checkMethodOrAssocCall`/`checkFieldAccess`（`E0339`）、泛型函数作值 `noteGenericFnValue`、探阶段纯性自检 `probeInvariantCheck`/`probeGuard`/`probeSelfCheck` | `cache.probeAll`、`ledger.gatedPending`（经 `effect`） | `cache.probeAll`、`in.*`、`ledger.*`（`probeGuard` 监控全部 9 项）、`state.*` | **`probeInvariantCheck`**（供 `typed_core_tests.ts`）、`probeGuard`、`probeSelfCheck`、`reportUnprovable`、`fillExtOpaque`、`commitDiscardedTy`、`assertProvableOperand`、`checkMethodOrAssocCall`、`checkFieldAccess`、`noteGenericFnValue` |
| 14 | `decl_check/patterns.ts` | 411 | 模式语法与形状 `checkPattern`/`isRefutable`/`checkPatternShape`（`E0319`/`E0320`）、`match` 穷尽性 `checkExhaustive`（`E0337`）、构造核查 `checkConstruct` 与名义可见性 `isNominal`（`E0311`/`E0314`/`E0315`/`E0352`） | 无 | `in.idx/importPathSegs/importedNames/predIx`、`state.ctx` | `checkPattern`、`isRefutable`、`checkPatternShape`、`checkExhaustive`、`checkConstruct`、`isNominal` |
| 15 | `decl_check/check.ts` | 1,852 | 自顶向下双向核对 `check`/`checkNode`/`checkShellRules`、逐节点规则 `checkRules`/`checkRulesAt`、叶子兼容 `leafCompat`、二元与下标核对、语句核对 `stmtCheck`/`blockLits`、只读 guard 形参模式 `checkGuardParamModes` | `ledger.typeIdEntries`（经 `effect`）、`state.activeCandidateSets/ctx/newStackOperand/pendingUnprovable` | `in.fnTypeidParams/idx/importPathSegs/importedNames/predIx`、`ledger.instUndet/out`、`state.*` | `check`、`blockLits`、`checkGuardParamModes` |
| 16 | `decl_check/decl_rules.ts` | 647 | 顶层与声明级检查：`E0501` 模块配对、`visitFn`、`checkFieldDefault`、`ImplDecl` 孤儿/重叠/`drop`/`Eq` 规则（`E0513`/`E0516`/`E0517`/`E0228`/`E0317`）、`StaticDecl`（`E0704`/`E0713`）、Trait 契约蕴含核对 `checkTraitImpl`（`E0507`/`E0508`/`E0511`）、模块末尾结算（`E0341`、`gatedPending`、未定泛型、`E0518`、泛型函数作值、内嵌常量表达式定型、`probeSelfCheck`） | `ledger.typeIdEntries`、`state.activeCandidateSets/ctx` | `in.file/idx/importedNames/moduleGated/predIx`、`ledger.*`、`state.activeCandidateSets/ctx` | `checkModulePairing`、`registerNominalTypeIds`、`checkTopDecls`、`settleModuleChecks` |
| 17 | `decl_check.ts`（入口） | 62 | 对外薄编排入口：`typedCore`、包级重叠检查 `checkPackageImplOverlap`（`E0317`）、模块声明与类型检查主编排 `checkDeclRules` | `typedCore.add(file)` | `in.file`、`ledger.out` | **`checkDeclRules`、`checkPackageImplOverlap`、`typedCore`** |

### 3.3 各模块搬入符号与现行起止行全集（100% 覆盖核验，未分配项 = 0）

以下每一项均经 AST 脚本在 `e97a8c34` 的 `compiler/src/verify/decl_check.ts` 上逐一定位核实：

- **`decl_check/codes.ts`（62 项）：** `E0112`..`E0106` (`:95`–`:153`，共 59 个码常量)、`FIX` (`:160`–`:221`)、`FixCode` (`:222`)、`NULL_ARG_FIX` (`:4051`)。
- **`decl_check/type_utils.ts`（52 项）：** `SYNTH_ERROR_METHODS` (`:225`)、`INT_BYTES` (`:227`–`:230`)、`INT_RANGES` (`:231`–`:237`)、`FLOATS` (`:238`)、`SCALARS` (`:239`)、`TYPE_KINDS` (`:240`–`:242`)、`EXPR_KINDS` (`:243`–`:249`)、`ALLOWED_OPERATORS` (`:251`–`:253`)、`BINARY_ARITH_BIT_OPS` (`:254`–`:256`)、`builtinLacksBinaryOp` (`:265`–`:290`)、`expandAliasWithMap` (`:392`–`:450`)、`substTypeParamsStatic` (`:452`–`:508`)、`CandSet` (`:1205`)、`candHeads` (`:1206`–`:1208`)、`candTypes` (`:1210`–`:1212`)、`candHeadsOpt` (`:1213`–`:1215`)、`OPAQUE_SPAN` (`:1323`)、`siteOf` (`:1325`–`:1327`)、`OPAQUE` (`:1328`)、`I64` (`:1329`)、`ISIZE` (`:1330`)、`USIZE` (`:1331`)、`U64` (`:1332`)、`BOOL` (`:1333`)、`NONCONSTRUCTIBLE_HEADS` (`:1335`–`:1337`)、`substSelf` (`:1339`–`:1376`)、`containsTypeParam` (`:1378`–`:1383`)、`scalarOf` (`:1385`–`:1388`)、`lastSeg` (`:1390`–`:1392`)、`isRefCtor` (`:1394`–`:1396`)、`NO_NULLABLE_INNER` (`:1401`)、`nullableInner` (`:1402`–`:1404`)、`typeHeadName` (`:1405`–`:1419`)、`nestedRefAfterSubst` (`:1422`–`:1454`)、`coreToTypeExpr` (`:1457`–`:1495`)、`coreToTypeExprOpt` (`:1497`–`:1504`)、`intLitValue` (`:1508`–`:1511`)、`exactInFloat` (`:1512`–`:1517`)、`substTypeParams` (`:2322`–`:2323`)、`wrapBuiltinRet` (`:2976`–`:2989`)、`handleMethodSig` (`:2995`–`:3007`)、`substSelfOrName` (`:3095`–`:3113`)、`fullRet` (`:3126`–`:3133`)、`recvKeyOf` (`:3370`–`:3377`)、`BUILTIN_HOSTS` (`:4066`–`:4069`)、`nameTy` (`:4911`)、`placeKey` (`:5699`–`:5707`)、`STR_NAMES` (`:6050`)、`errorNamesOf` (`:6467`–`:6468`)、`isNeverTy` (`:6683`–`:6684`)、`NUMERIC_WANTS` (`:6952`)、`keyOf` (`:9807`–`:9814`)。
- **`decl_check/impl_pat.ts`（19 项）：** `ImplPatArg` (`:902`–`:905`)、`ImplPat` (`:906`–`:915`)、`ImplEntity` (`:917`–`:928`)、`ImplProvider` (`:930`–`:934`)、`patVarsOf` (`:938`–`:948`)、`normHead` (`:950`)、`constKeyOf` (`:952`–`:965`)、`KnownName` (`:968`)、`patOfType` (`:970`–`:1033`)、`patBucket` (`:1035`–`:1044`)、`serPat` (`:1046`–`:1059`)、`matchPat` (`:1062`–`:1130`)、`xa_lenOf` (`:1132`–`:1134`)、`unifyPat` (`:1137`–`:1177`)、`patEq` (`:1179`–`:1181`)、`implIdOf` (`:1183`–`:1185`)、`recvBucketOf` (`:1188`–`:1199`)、`OpResolution` (`:1218`–`:1224`)、`ProvKey` (`:1227`)。
- **`decl_check/index.ts`（11 项）：** `VariantInfo` (`:294`–`:299`)、`DeclIndex` (`:300`–`:327`)、`mkBuiltinTrait` (`:329`–`:374`)、`mkRangeStruct` (`:376`–`:390`)、`buildIndex` (`:510`–`:895`)、`pickProvider` (`:1233`–`:1253`)、`implInstOf` (`:1259`–`:1269`)、`traitImplMatch` (`:1277`–`:1290`)、`inherentProviderFor` (`:1293`–`:1301`)、`dropProviderFor` (`:1304`–`:1313`)、`explicitEqFor` (`:1316`–`:1318`)。
- **`decl_check/context.ts`（工厂 + 39 个辅助函数/常量/接口）：** `Noted` (`:70`–`:74`)、`createDeclCheckCtx`（承接 §2.3 第 II 组全部 29 项绑定及导入名预扫 `:6714`–`:6728`、`scanTypeidParams` `:2898`–`:2922`）、`uOf` (`:1607`)、`declTy` (`:1609`–`:1610`)、`effect` (`:1617`–`:1620`)、`diag` (`:1621`–`:1627`)、`tyNoteKey` (`:1631`–`:1644`)、`notePrio` (`:1645`–`:1646`)、`notePh` (`:1649`–`:1652`)、`mergeArgs` (`:1654`–`:1682`)、`putCallInst` (`:1684`–`:1687`)、`putCtorInst` (`:1688`–`:1691`)、`noteCall` (`:1692`–`:1720`)、`noteCtor` (`:1721`–`:1732`)、`expandTypeAlias` (`:1734`–`:1735`)、`scalarOfResolved` (`:1737`–`:1738`)、`FnCtx` (`:2926`–`:2942`)、`Fence` (`:2948`–`:2950`)、`variantOf` (`:2957`–`:2968`)、`patHeadName` (`:2971`–`:2974`)、`resolveNominalHost` (`:3115`–`:3122`)、`okWant` (`:3365`–`:3368`)、`SPECIAL_NAMES` (`:6052`)、`GENERIC_NOMINAL_BUILTINS` (`:6055`)、`resolveTypeName` (`:6063`–`:6069`)、`isExternalType` (`:6074`–`:6077`)、`provablyDistinct` (`:6079`–`:6080`)、`knownName` (`:6081`)、`unkCat` (`:6084`–`:6085`)、`unknownTypeName` (`:6086`–`:6087`)、`DEFERRED_CTORS` (`:6693`)、`extSourceOf` (`:6703`–`:6713`)、`onResolvedModule` (`:6731`–`:6739`)、`modFnOf` (`:6741`–`:6744`)、`hostNameOf` (`:6751`–`:6758`)、`memberVisible` (`:6759`–`:6762`)、`hostVisible` (`:6763`–`:6765`)、`gatedBy` (`:6768`)、`deferredOwnerIn` (`:6770`–`:6784`)、`containsDeferredTy` (`:6785`)、`spanWithin` (`:6954`–`:6957`)、`errReportedAt` (`:6959`–`:6960`)、`extOpaqueTy` (`:6981`)、`commitExtOpaque` (`:6982`–`:6989`)。
- **`decl_check/ctfe.ts`（20 项，`:6119` 冗余别名删除）：** `checkAliasCycles` (`<main:1741-1770>`)、`ConstVal` (`:1773`–`:1780`)、`isValidConstType` (`:1786`–`:1796`)、`wrapConstInt` (`:1798`–`:1802`)、`fitConstInt` (`:1804`–`:1820`)、`evalBuiltinConst` (`:1822`–`:1848`)、`evalConstDeclByKey` (`:1853`–`:1873`)、`evalConstVal` (`:1875`–`:2190`)、`initCtfe` (`<main:2192-2195>`)、`verifyConstDecl` + `checkConstDecls` (`:2859`–`:2884`)、`evalArrayLenExpr` (`:4625`–`:4637`)、`lenValOf` (`:4640`–`:4646`)、`normalizeTy` (`:4654`–`:4697`)、`tyHasOpaque` (`:4843`–`:4861`)、`stripOpaque` (`:4864`–`:4876`)、`fillOpaque` (`:4882`–`:4901`)、`commitTy` (`:4907`–`:4910`)、`expandTargetAlias` (`:6090`–`:6118`)、`showType` (`:6505`–`:6534`)。
- **`decl_check/bounds.ts`（25 项）：** `DISCRETE_CONST_SCALARS` (`:1782`–`:1784`)、`erasureWant` (`:2198`–`:2207`)、`checkErasureLeaf` (`:2216`–`:2258`)、`checkErrorDeclsAndTypeTree`（承接 `generics` `:2271`、`<main:2272-2289>` 与 `:2856` `walkTypes(file)`）、`extractBounds` (`:2291`–`:2307`)、`extractConstParams` (`:2309`–`:2320`)、`satisfiesTrait` (`:2327`–`:2497`)、`satisfiesOrd` (`:2499`–`:2500`)、`computeCandidateSet` (`:2505`–`:2560`)、`extractCandidateSets` (`:2562`–`:2573`)、`candNorm` (`:2576`)、`mentionsOpaqueTy` (`:2577`–`:2578`)、`candHas` (`:2580`–`:2587`)、`satisfiesCandidateSet` (`:2588`–`:2603`)、`implBoundFailures` (`:2615`–`:2642`)、`implBoundsOk` (`:2643`–`:2648`)、`traitImplFor` (`:2651`–`:2656`)、`checkConstGenericArg` (`:2658`–`:2692`)、`walkTypes` (`:2696`–`:2855`，含局部 `seen` `:2695`)、`hasUnresolvedTraitBound` (`:3034`–`:3041`)、`findTraitBoundMethod` (`:3043`–`:3057`)、`findTraitBoundOperator` (`:3059`–`:3070`)、`substCand` (`:3076`–`:3093`)、`checkErrorDecl` (`:10054`–`:10154`)。
- **`decl_check/literals.ts`（15 项）：** `inferLiteralTargetType` (`:4071`–`:4080`)、`literalTyOf` (`:4925`–`:4940`)、`FORBIDDEN_HEADS` (`:6049`)、`literalFamily` (`:6536`–`:6545`)、`literalCompat` (`:6547`–`:6549`)、`litRangeCheck` (`:6565`–`:6582`)、`negLitRangeCheck` (`:6584`–`:6597`)、`litTargets` (`:6599`–`:6603`)、`badLitCandidate` (`:6605`–`:6613`)、`litOpenName` (`:6614`–`:6618`)、`literalCompatCo` (`:6619`–`:6681`)、`literalOnly` (`:6883`–`:6894`)、`literalValued` (`:6896`–`:6910`)、`literalNaturalType` (`:6912`–`:6940`)、`scalarLiteralOnly` (`:6942`–`:6951`)。
- **`decl_check/compat.ts`（18 项）：** `WIDEN` (`:6024`–`:6028`)、`normScalar` (`:6047`)、`heapUnboxSite` (`:6126`–`:6132`)、`compat` (`:6134`–`:6136`)、`compatCo` (`:6143`–`:6323`)、`typeArgCompat` (`:6325`–`:6342`)、`fnModesMatch` (`:6347`–`:6351`)、`typeSame` (`:6355`–`:6439`)、`dynTraitSame` (`:6444`–`:6449`)、`errorSpecSame` (`:6451`–`:6460`)、`nullableRetOf` (`:6462`–`:6465`)、`errorChannelRejects` (`:6474`–`:6478`)、`checkErrorChannel` (`:6485`–`:6494`)、`raiseSourceNames` (`:6496`–`:6501`)、`isScalarLike` (`:6502`–`:6504`)、`noteCompat` (`:7058`–`:7069`)、`reportHeapUnbox` (`:7071`–`:7075`)、`valueOperand` (`:7083`–`:7089`)。
- **`decl_check/operators.ts`（12 项）：** `unifyForParam` (`:3142`–`:3198`)、`instantiateSig` (`:3209`–`:3345`)、`memberCallSig` (`:3386`–`:3451`)、`boundMemberSig` (`:3454`–`:3457`)、`CMP_OPS` (`:7091`)、`providerShapeBad` (`:7094`–`:7100`)、`opCallOf` (`:7108`–`:7147`)、`candOk` (`:7153`–`:7168`)、`missingOpMsg` (`:7171`–`:7174`)、`unaryOp` (`:7180`–`:7202`)、`operatorShapeError` (`:9226`–`:9278`)、`validateOperatorMethod` (`:9280`–`:9330`)。
- **`decl_check/call_sig.ts`（20 项）：** `memCallKind` (`:3009`–`:3032`)、`fnTypeOfBinding` (`:3134`–`:3139`)、`errorSynthMethod` (`:3351`–`:3358`)、`sigOf` (`:3459`–`:3963`)、`genericArityOf` (`:3966`–`:4005`)、`errorCmpHint` (`:4012`–`:4023`)、`calleeDeclOf` (`:4029`–`:4044`)、`nullArgTypeParamHint` (`:4052`–`:4063`)、`isTraitValueMethodAllowed` (`:4082`–`:4087`)、`candidateSupportsMethod` (`:4093`–`:4096`)、`candConstDecl` (`:4098`–`:4104`)、`placeCallType` (`:4398`–`:4427`)、`lvalueType` (`:4428`–`:4464`)、`mayBeIterable` (`:4468`–`:4488`)、`elemOf` (`:4489`–`:4502`)、`iterCallInfo` (`:4506`–`:4531`)、`containsIterCall` (`:4535`–`:4550`)、`memberTyOf` (`:4700`–`:4741`)、`typeNameCallee` (`:6971`–`:6975`)、`userCallee` (`:7574`–`:7588`)。
- **`decl_check/synth.ts`（28 项）：** `tyWriteAudit` (`:85`)、`bindCondEnv` (`:4553`–`:4557`)、`bindPatternEnv` (`:4559`–`:4563`)、`catchBinderTy` (`:4568`–`:4574`)、`armScopeEnv` (`:4576`–`:4583`)、`closureBodyEnv` (`:4589`–`:4598`)、`blockTailEnv` (`:4603`–`:4616`)、`shellArmEnv` (`:4619`–`:4622`)、`classifyOptChain` (`:4765`–`:4769`)、`rewriteOptChain` (`:4770`–`:4779`)、`assertSettled` (`:4781`–`:4786`)、`bindsOwnScope` (`:4788`)、`inSettleExtent` (`:4796`–`:4800`)、`settleOptChains` (`:4801`–`:4822`)、`synth` (`:4824`–`:4826`)、`synthSettled` (`:4827`–`:4840`)、`commitValueTy` (`:4916`–`:4923`)、`probeType` (`:4948`–`:4955`)、`synthShell` (`:5031`–`:5083`)、`synthRaw` (`:5086`–`:5422`)、`bindPattern` (`:5507`–`:5561`)、`bindCond` (`:5686`–`:5697`)、`matchExhaustive` (`:5898`–`:5929`)、`loopHasBreak` (`:5932`–`:5945`)、`exprDiverges` (`:5946`–`:5964`)、`diverges` (`:5965`–`:5976`)、`blockDiverges` (`:5977`–`:5979`)、`checkReturnExits` (`:5980`–`:5990`)。
- **`decl_check/unprovable.ts`（13 项）：** `probeInvariantCheck` (`:91`)、`checkMethodOrAssocCall` (`:4107`–`:4270`)、`checkFieldAccess` (`:4273`–`:4369`)、`unresolvedHost` (`:4375`–`:4387`)、`probeExprs` (`:4967`–`:4982`)、`probeGuard` (`:4984`–`:5016`)、`probeSelfCheck` (`:5018`–`:5021`)、`probeRef` (`:6786`–`:6880`)、`reportUnprovable` (`:6991`–`:7045`)、`noteGenericFnValue` (`:7415`–`:7458`)、`assertProvableOperand` (`:7462`–`:7490`)、`fillExtOpaque` (`:7650`–`:7657`)、`commitDiscardedTy` (`:8719`–`:8731`)。
- **`decl_check/patterns.ts`（6 项）：** `checkPattern` (`:5425`–`:5492`)、`isRefutable` (`:5494`–`:5504`)、`checkPatternShape` (`:5564`–`:5683`)、`checkExhaustive` (`:5709`–`:5767`)、`checkConstruct` (`:5770`–`:5894`)、`isNominal` (`:5993`–`:6020`)。
- **`decl_check/check.ts`（17 项）：** `INT_SET` (`:2503`)、`fenceRootInfo` (`:7210`–`:7232`)、`leafCompat` (`:7233`–`:7412`)、`BIN_ARITH` (`:7492`)、`checkBinaryCompat` (`:7493`–`:7572`)、`checkIndexExpr` (`:7591`–`:7640`)、`checkRules` (`:7662`–`:7668`)、`checkArgs` (`:7674`–`:7694`)、`checkRulesAt` (`:7696`–`:8603`)、`unwrapCompat` (`:8609`–`:8618`)、`checkShellRules` (`:8626`–`:8713`)、`blockLits` (`:8732`–`:8741`)、`check` (`:8748`–`:8769`)、`compatOn` (`:8772`–`:8776`)、`checkNode` (`:8782`–`:8821`)、`stmtCheck` (`:8823`–`:9219`)、`checkGuardParamModes` (`:9336`–`:9344`)。
- **`decl_check/decl_rules.ts`（29 项 + 局部去重集）：** `checkModulePairing` (`<main:2260-2268>`)、`registerNominalTypeIds` (`<main:2887-2895>`)、`visitFn` (`:9346`–`:9383`)、`checkFieldDefault` (`:9387`–`:9400`)、`checkTopDecls` (`<main:9406-9677>`，含局部 `seenOperators`/`seenTraitImpls`/`seenEqSources` `:9402`–`:9404`)、`settleModuleChecks`（含 `:9679`–`:9685` `E0341`、`:9688`–`:9692` `gatedPending`、`reportUndet` `:9696`–`:9707`、`:9708`–`:9711` `E0518`、`<main:9714-9750>` 泛型函数作值、`<main:9755-9793>` 类型内嵌常量定型、`:9797` `probeSelfCheck`）、`bareTypeName` (`:9817`–`:9821`)、`isSelfType` (`:9827`–`:9833`)、`keyNorm` (`:9836`–`:9857`)、`sigKey` (`:9861`–`:9864`)、`sigCompat` (`:9867`–`:9890`)、`contractKeys` (`:9892`–`:9893`)、`conjuncts` (`:9896`–`:9898`)、`isTrueLit` (`:9901`)、`RelBound` (`:9905`)、`numLit` (`:9906`–`:9911`)、`relBound` (`:9912`–`:9929`)、`boundImplies` (`:9932`–`:9941`)、`clauseImplies` (`:9944`–`:9946`)、`singleImplies` (`:9947`–`:9952`)、`provablyNotImplies` (`:9955`–`:9958`)、`checkTraitImpl` (`:9970`–`:10052`)。
- **入口 `decl_check.ts`（3 项导出）：** `typedCore` (`:93`)、`checkPackageImplOverlap` (`:1526`–`:1584`)、`checkDeclRules` (`:1586`–`:9800` 的编排壳)。

### 3.4 模块间调用关系图与唯一互递归对说明

```mermaid
flowchart TD
  Entry["verify/decl_check.ts<br/>(checkDeclRules / checkPackageImplOverlap / typedCore)"]
  DeclRules["decl_check/decl_rules.ts<br/>(顶层声明 / visitFn / checkTraitImpl / 模块结算)"]
  Check["decl_check/check.ts<br/>(check / checkRulesAt / stmtCheck / leafCompat)"]
  Patterns["decl_check/patterns.ts<br/>(模式 / 穷尽性 E0337 / 构造 E0314-E0315)"]
  Unprov["decl_check/unprovable.ts<br/>(reportUnprovable E0348 / E0339 / probeGuard)"]

  subgraph MutualPair["唯一跨文件互递归对（纯函数声明提升，加载期零求值）"]
    Synth["decl_check/synth.ts<br/>(settleOptChains / synth / probeType / shellArmEnv)"]
    CallSig["decl_check/call_sig.ts<br/>(sigOf / lvalueType / iterCallInfo / memberTyOf)"]
    Synth <-->|"synthRaw → sigOf<br/>sigOf → synth / shellArmEnv"| CallSig
  end

  Ops["decl_check/operators.ts<br/>(instantiateSig / memberCallSig / opCallOf)"]
  Compat["decl_check/compat.ts<br/>(compat / compatCo / typeSame / E0216)"]
  Literals["decl_check/literals.ts<br/>(字面量范围 E0312-E0313 / literalCompat)"]
  Bounds["decl_check/bounds.ts<br/>(satisfiesTrait / CandSet / walkTypes / checkErrorDecl)"]
  Ctfe["decl_check/ctfe.ts<br/>(别名环 / CTFE / normalizeTy / commitTy / showType)"]
  Ctx["decl_check/context.ts<br/>(DeclCheckCtx / effect / diag / noteCall / 路径与名字查询)"]
  Index["decl_check/index.ts<br/>(DeclIndex / buildIndex / pickProvider)"]
  ImplPat["decl_check/impl_pat.ts<br/>(ImplPat / patOfType / matchPat / unifyPat / serPat)"]
  TypeUtils["decl_check/type_utils.ts<br/>(expandAliasWithMap / substSelf / keyOf / 标量表)"]
  Codes["decl_check/codes.ts<br/>(诊断码常量 / FIX)"]

  Entry --> DeclRules
  DeclRules --> Check
  Check --> Patterns --> Unprov --> Synth
  Check --> Unprov
  Check --> Synth
  Check --> CallSig
  Synth --> Ops
  CallSig --> Ops
  Ops --> Compat
  Ops --> Literals
  Ops --> Bounds
  Compat --> Ctfe
  Literals --> Bounds
  Bounds --> Ctfe --> Ctx --> Index --> ImplPat --> TypeUtils
  Ctx --> Codes
```

**为什么保留 `call_sig.ts ↔ synth.ts` 一对互递归，以及如何安全初始化：**
- **语义原因：** Jenny 中函数/方法调用结果类型依赖实参和接收者类型（`sigOf` 调 `synth`），而表达式类型又包含调用表达式本身（`synthRaw` 的 `CallExpr` 分支调 `sigOf`）；同时 `containsIterCall` 遍历壳臂作用域需读 `shellArmEnv`。这是语言语法树层面的固有互递归。若强行合并成一个文件会得到 >1,530 行的混合文件；拆开后职责清晰（签名解析 vs 表达式定型）。（若用户倾向全图零循环，可取 §8 `R1` 选项 C 合为单文件）。
- **初始化零风险保证：** 在 ES Modules（Node v24 原生 TS 执行）中，`export function` 声明在模块图的 **Link（链接）阶段**即完成绑定提升，早于 **Evaluate（求值）阶段**。`call_sig.ts` 顶层无任何模块级状态或加载期函数调用，`synth.ts` 顶层仅有字面量常量 `{ cb: null }`（`tyWriteAudit`），两文件在模块加载阶段互不读取对方的任何值绑定，不存在 TDZ（暂时性死区）或初始化顺序风险。

---

## 4. 流水线逐阶段核对与导出符号单一定位（SOP §4.2 第 2 项）

### 4.1 导出符号全仓消费点实测

`decl_check.ts` 现行共有 **68 个 `export` 声明**：58 个诊断码常量（`:95`–`:152`，实测外部 **0 处**导入）+ 10 个函数/类型/状态符号。全仓 `import ... decl_check` 及这 10 个导出符号在 `decl_check.ts` 之外的全部命中原样输出如下：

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
| `probeInvariantCheck` | `compiler/src/verify/decl_check/unprovable.ts` | 第 4 段将 `compiler/tests/core/typed_core_tests.ts:21` 改为 `import { probeInvariantCheck } from "../../src/verify/decl_check/unprovable.ts";` |
| 58 个诊断码常量 `E0112`..`E0326` | `compiler/src/verify/decl_check/codes.ts` | 外部无消费方；仅 `verify/decl_check/*.ts` 内部导入，`decl_check.ts` 不再导出 |

### 4.3 编译器全链路逐阶段核对表（对照 [架构图纸](../rules/compiler_architecture_guide.md) §1）

| 流水线阶段 | 与 `decl_check` 的数据契约 | 拆分是否改动外部契约 | 平行表 / 裸名表核查（[`lessons.md`](../rules/lessons.md) 第 13 条） |
| :--- | :--- | :--- | :--- |
| 1. 前端解析与门禁 (`check_file.ts`) | `decl_check` 在 `context.ts` 内调 `featureGate(file)` 取 `moduleGated` 事实 (`:6967`) | 否 | 无 |
| 2. Core 去糖与名字解析 (`core/lower.ts`, `resolve/resolver.ts`) | 输入已打好 `TypeName.declKey` 的 Core AST 及 `declRefs: ReadonlyMap<object, DeclRef>` | 否 | `decl_check` 只消费 `declRefs`（`context.ts`），不自建路径解析 |
| 3a. 声明与双向定型 (`sema/check.ts` → `verify/decl_check.ts`) | 入口签名 `checkDeclRules` 与 `checkPackageImplOverlap` 完全不变；向 Core AST 节点写 `ty` / `coerce` / `inst` / `iterFn` / `ext` / `itemTy` / `secondTy` / `binderTy` | 否 | `buildIndex`（`index.ts`）仍唯一经 `installNameTable` + `unameOfKey` 按 `DeclKey` 唯一名建表，不新增任何表 |
| 3b. 借用与所有权检查 (`borrow_cfg/build.ts`, `ownership_checker.ts`) | 只读 Core 节点上的 `ty` / `coerce` / `itemTy` / `binderTy`（架构图纸 §5 坑 7） | 否（零改动） | 无新增表 |
| 3c–3d. 边界证明与效果推导 (`bounds_prover.ts`, `effect_inferencer.ts`) | 只读 Core AST，不直接导入 `decl_check` | 否（零改动） | 无 |
| 4. 参考后端 (`backend/js/gen.ts`, `jrt`) | 读 `typedCore`、Core 节点 `ty`/`coerce`/`inst`，调 `expandAliasWithMap`、`patOfType`、`serPat`（第 1 段改直接导入路径） | 仅 `gen.ts:52` 导入路径指向新唯一定义处，运行逻辑零改动 | 共用同一份 `expandAliasWithMap`、`patOfType`、`serPat`，无第二份拷贝 |

---

## 5. 影响面与触点（SOP §4.2 第 3 项）

### 5.1 `docs/tests/patch_census.py` 逐文件模拟实测与修改方案

`docs/tests/patch_census.py:15`–`:20` 目前写死扫描列表 `FILES = ["verify/decl_check.ts", ...]`。
- **若不改 `patch_census.py`：** 代码搬入 `verify/decl_check/*.ts` 后将脱离统计视野，`decl_check.ts` 行从 `5 / 3 / 4 / 140 / 34 / 0 / 6` 跌向全 `0`，制造补丁指标大幅“下降”的假象并丧失后续切片对 `verify/decl_check/*.ts` 的监控。
- **拆分后各文件预期分布（在 `e97a8c34` 上按 `patch_census.py` 原正则表达式逐行模拟实测）：**

| 文件 | S | F | T | R | W | K | G | 说明 |
| :--- | --: | --: | --: | --: | --: | --: | --: | :--- |
| `verify/decl_check/codes.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | — |
| `verify/decl_check/type_utils.ts` | 1 | 1 | 0 | 4 | 7 | 0 | 0 | `S=1` 来自 `:247` `EXPR_KINDS` |
| `verify/decl_check/impl_pat.ts` | 0 | 0 | 0 | 1 | 2 | 0 | 0 | — |
| `verify/decl_check/index.ts` | 0 | 0 | 0 | 4 | 0 | 0 | 0 | — |
| `verify/decl_check/context.ts` | 0 | 0 | 4 | 7 | 1 | 0 | 0 | `T=4` 来自 `callInst`/`ctorInst`/`assocAmbig`/`assocOverlap` |
| `verify/decl_check/ctfe.ts` | 0 | 0 | 0 | 2 | 6 | 0 | 0 | — |
| `verify/decl_check/bounds.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 | — |
| `verify/decl_check/literals.ts` | 1 | 1 | 0 | 5 | 3 | 0 | 0 | `S=1` 来自 `:6906` `literalValued` |
| `verify/decl_check/compat.ts` | 0 | 0 | 0 | 9 | 1 | 0 | 0 | — |
| `verify/decl_check/operators.ts` | 0 | 0 | 0 | 8 | 0 | 0 | 0 | — |
| `verify/decl_check/call_sig.ts` | 0 | 0 | 0 | 24 | 1 | 0 | 0 | — |
| `verify/decl_check/synth.ts` | 3 | 1～2 | 0 | 12 | 3 | 0 | 0 | `S=3` 来自 `synthShell`/`synthRaw`/`exprDiverges` |
| `verify/decl_check/unprovable.ts` | 0 | 0 | 0 | 8 | 2 | 0 | 0 | — |
| `verify/decl_check/patterns.ts` | 0 | 0 | 0 | 1 | 3 | 0 | 0 | — |
| `verify/decl_check/check.ts` | 0 | 0 | 0 | 41 | 2 | 0 | 5 | `G=5` 来自负整数字面量与管道 `.grouped`/`.pipe` |
| `verify/decl_check/decl_rules.ts` | 0 | 0 | 0 | 10 | 0 | 0 | 1 | `G=1` 来自 `:9909` `numLit` |
| `verify/decl_check.ts` | 0 | 0 | 0 | 3 | 0 | 0 | 0 | — |
| **子项合计（目标值，待实测）** | **5** | **3～4** | **4** | **140** | **34** | **0** | **6** | **与现行单文件 `5/3/4/140/34/0/6` 守恒** |

*注：`F` 列写 `3～4（目标值，待实测）` 的原因：`patch_census.py:27` 的 `FUNC` 正则要求单行函数头以 `{` 结尾；原 `:5946` `const exprDiverges = (...)` 多行箭头头未命中 `FUNC`，与前文合并记在同一桶内；拆出改为 `export function exprDiverges(...)` 后若函数头单行以 `{` 结尾会被识别为独立函数名，使 `F` 从 `3` 变为更准确的 `4`。*

- **修改方案（待裁定 `R3`，建议第 1 段同批改）：** 在 `docs/tests/patch_census.py` 的 `census(root)` 中，当 `os.path.isdir(os.path.join(root, "src", "verify/decl_check"))` 为真时，自动将其下排序后的 `verify/decl_check/*.ts` 并入扫描文件列表。这样新树对照旧树（`<当前>/compiler <基准>/compiler`）时，`**合计**` 行自动对旧单文件与新文件组求和比对，每一段都能直接核验 `S/T/R/W/K/G` 增减全为 `0`。

### 5.2 全仓工具与文档触点表

| 触点文件 | 现行位置与行为 | 是否要改 | 在哪一段改 |
| :--- | :--- | :--- | :--- |
| `docs/tests/patch_census.py` (`:15`–`:35`) | 硬编码 `verify/decl_check.ts` | **是**（若 `R3` 取 A）：动态并入 `verify/decl_check/*.ts` | 第 1 段 |
| `compiler/src/backend/js/gen.ts` (`:52`) | 从 `decl_check.ts` 导入 7 个符号 | **是**：拆成从 `decl_check.ts`、`type_utils.ts`、`impl_pat.ts` 各自唯一定义处导入 | 第 1 段 |
| `compiler/tools/ty_audit.ts` (`:32`) | 从 `decl_check.ts` 导入 `tyWriteAudit`（E36） | **是**：改从 `decl_check/synth.ts` 导入 | 第 4 段 |
| `compiler/tests/core/typed_core_tests.ts` (`:21`) | 从 `decl_check.ts` 导入 `probeInvariantCheck`（E31） | **是**：改从 `decl_check/unprovable.ts` 导入 | 第 4 段 |
| `compiler/src/sema/check.ts` (`:20`) | 导入 `checkDeclRules`、`checkPackageImplOverlap` | **否**（留在 `verify/decl_check.ts`） | — |
| `compiler/tests/sema/type_tests.ts` (`:31`) | 导入 `checkDeclRules` | **否**（留在 `verify/decl_check.ts`） | — |
| `compiler/src/state_reset.ts` (`:56`) | 豁免登记 `verify/decl_check.ts#typedCore` | **否**（`typedCore` 留在 `verify/decl_check.ts`） | — |
| `compiler/tools/state_scan.ts` / `state_guard.ts` (`:64`–`:70`) | `listTs(srcDir)` 递归扫描 `compiler/src/` 下全部 `.ts` | **否**（新目录 `src/verify/decl_check/` 自动在 E37 扫描范围内） | — |
| `compiler/tools/sym.ts` (`:62`–`:75`) | 递归扫描 `src/`；`--in decl_check` 按路径子串 `includes("decl_check")` 过滤 | **否**（`src/verify/decl_check/*.ts` 路径含 `decl_check`，自动命中） | — |
| `compiler/tools/regress.ts`（E1–E39） | 无硬编码 `decl_check.ts` 路径（仅经 E9/E31/E36 间接调用上述测试/工具） | **否** | — |
| `docs/rules/compiler_architecture_guide.md` (`:28,:49,:84-106,:155-160,:181`) | §2.4 为旧版 8,904 行单文件行号地标表 | **是**：把 §2.4 替换为 `verify/decl_check/` 模块职责与入口符号表，同步 §1 与 §3 | 第 5 段收官 |
| `docs/tests/2026-11-16_*_probes/*.py` 等历史变异脚本 | 历史验收一次性存档脚本，不在 `regress` 中 | **否**（只读历史记录，不改） | — |

### 5.3 AST 节点构造与身份键触点核查（SOP §4.2 第 3 项 & `lessons.md` 第 13 条）

本次拆分**不新增、不删除、不改名任何 AST 节点字段**，`core/ast.ts` 的 `NON_CHILD_KEYS`（`:78`）保持不变。`decl_check.ts` 内所有手造或浅拷贝 `TypeName` / `TypeExpr` 节点的位置（如 `:1610` `declTy`、`:4868` `stripOpaque`、`:4891` `fillOpaque`、`:9472` `ImplDecl` 的 `selfT` 保留 `declKey`/`declSegs`）均**原封不动随所属函数整体搬迁**，不改任何一行构造表达式。

---

## 6. 分段实施计划（5 段渐进式零差异拆分）

编码任务按 [`git_commit.md`](../rules/git_commit.md) §2 与 [实施 SOP](../rules/implementation_sop.md) §6 第 8 条分 **5 段**依次提交（每段一条 `feat(compiler)`，可跨会话按段交接；全部完成后补任务日志 `docs(tasks)`）。**任何一段未达“零差异 + 门禁全绿 + 零重复定义”即停下排查，不进入下一段。**

### 通用单段门禁（第 1～5 段每段必跑）

1. **类型与全量回归（导出副本 G4）：** `tsc` 0 错误；导出副本上 `node tools/regress.ts`（E1–E39 全过，含 E34 `skip_gate`、E36 `ty_audit --gate`、E37 `state_guard`、E38 `check_perf_guard`、E39 `op_method_parity`）与 `node tools/regress.ts --catalog`。
2. **全仓诊断零差异（硬门槛）：** 导出上一段提交副本 `$PREV` 与本段提交副本 `$CUR`，运行 `node tools/impact_scan.ts "$PREV" "$CUR"`，**新增拒绝、新增接受、其他诊断变化、异常变化四项必须全部为 `0`**。
3. **补丁指标守恒：** `python3 docs/tests/patch_census.py "$CUR/compiler" "$PREV/compiler"`，`**合计**` 行 `S`、`T`、`R`、`W`、`K`、`G` 变化全部为 `0`（`F` 仅允许 §5.1 说明的 `0` 或 `+1`）。
4. **无转发层与无重复定义 `grep` / AST 判据（每段必跑）：**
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

### 各段内容与预计规模

| 段号 | 搬迁内容 | 新文件预计行数（均为目标值，待实测） | 本段额外检查 |
| :---: | :--- | :--- | :--- |
| **第 1 段**<br/>顶层拆出 | 不动 `checkDeclRules` 闭包体，先拆出文件顶层与底部纯函数/索引：<br/>1. 建 `decl_check/codes.ts`、`decl_check/type_utils.ts`（先收顶层部分 + `:9807` `keyOf`）、`decl_check/impl_pat.ts`、`decl_check/index.ts`；<br/>2. 更新 `backend/js/gen.ts:52` 直接从新模块导入 `expandAliasWithMap`、`patOfType`、`serPat`、`ImplPat`、`ImplPatArg`；<br/>3. 同步更新 `docs/tests/patch_census.py`（若 `R3` 取 A）。 | `codes.ts` ~140 行<br/>`type_utils.ts` ~370 行<br/>`impl_pat.ts` ~310 行<br/>`index.ts` ~570 行<br/>（`decl_check.ts` 降至 ~8,800 行） | 跑通用门禁 1～4；验证 `patch_census` 新旧对照 `**合计**` 全 `0` |
| **第 2 段**<br/>上下文显式化 + CTFE 与约束层 | 1. 建 `decl_check/context.ts`（`DeclCheckCtx` 四分组、`createDeclCheckCtx`、`effect`/`diag`/`noteCall`/`noteCtor`、路径与类型名基础查询），**一次性把 `checkDeclRules` 内全部 29 项共享绑定切换为 `dc.*` 访问并删去原闭包变量**（禁同步桥接），将剩余纯工具补入 `type_utils.ts`；<br/>2. 拆出 `decl_check/ctfe.ts` 与 `decl_check/bounds.ts`（含文件底部 `:10054` `checkErrorDecl`）。 | `type_utils.ts` 增至 ~480 行<br/>`context.ts` ~380 行<br/>`ctfe.ts` ~680 行<br/>`bounds.ts` ~790 行<br/>（`decl_check.ts` 降至 ~6,950 行） | 跑通用门禁 1～4；因新增模块顶层 `ReadonlySet` 常量，按 SOP §5 G4 额外跑一次 `node tools/regress.ts --full --with-cli` 验证跨用例零残留 |
| **第 3 段**<br/>字面量、兼容与算符层 | 拆出全部不依赖 `synth`/`check` 的中层判定模块：<br/>1. `decl_check/literals.ts`；<br/>2. `decl_check/compat.ts`；<br/>3. `decl_check/operators.ts`（含 `instantiateSig`、`memberCallSig`、`opCallOf`、`validateOperatorMethod`）。 | `literals.ts` ~250 行<br/>`compat.ts` ~400 行<br/>`operators.ts` ~490 行<br/>（`decl_check.ts` 降至 ~5,850 行） | 跑通用门禁 1～4；重点核对 E32（转换网格 v2）与 E39（`op_method_parity`） |
| **第 4 段**<br/>调用签名、定型、可证性与模式层 | 1. 拆出 `decl_check/call_sig.ts` 与 `decl_check/synth.ts`（唯一互递归对），更新 `tools/ty_audit.ts:32` 导入 `tyWriteAudit`；<br/>2. 拆出 `decl_check/unprovable.ts`，更新 `tests/core/typed_core_tests.ts:21` 导入 `probeInvariantCheck`；<br/>3. 拆出 `decl_check/patterns.ts`。 | `call_sig.ts` ~880 行<br/>`synth.ts` ~720 行<br/>`unprovable.ts` ~600 行<br/>`patterns.ts` ~440 行<br/>（`decl_check.ts` 降至 ~3,250 行） | 跑通用门禁 1～4；核对 `typed_core_tests.ts` 中 `probeInvariantCheck` 自检与 `ty_audit.ts --gate` 写入冲突 = 0 |
| **第 5 段**<br/>双向核对核心、声明级规则与文档收官 | 1. 拆出 `decl_check/check.ts`（若 `R1` 取 B 则拆为 `check.ts` + `stmt_check.ts`）与 `decl_check/decl_rules.ts`（含文件底部 `:9817`–`:10052` `checkTraitImpl` 及关系域辅助）；<br/>2. `verify/decl_check.ts` 收口为薄编排入口；<br/>3. 更新 `docs/rules/compiler_architecture_guide.md` §1、§2.4、§3；<br/>4. 对相对基准 `e97a8c34` 做一次端到端总对照（`impact_scan` + `patch_census` + 新种子 `fuzz --n 3000`）。 | `check.ts` ~1,890 行<br/>`decl_rules.ts` ~680 行<br/>`decl_check.ts` ~90 行 | 跑通用门禁 1～4 + 相对基准 `e97a8c34` 全程 `impact_scan` 零差异 + `node tools/fuzz.ts --n 3000 --seed 20261118 --show 0` + 防线清单 FC-1～FC-9 逐号回填 |

---

## 7. 必做失败关闭防线清单（SOP §4.2 第 4 项）

编码任务每段及最终 G4 时，须在任务日志中逐号对照本清单回填核验结论与 `文件:行号`；任何一条查不过，立即停下修复，不得放行进入下一段：

1. **FC-1 零转发层与零重复定义：** `verify/decl_check.ts` 与 `verify/decl_check/*.ts` 中严禁出现 `export { ... } from` 或 `export * from`，严禁同一顶层函数/常量/类型在两处各留一份。
   - **怎么查：** 执行 §6 通用门禁第 4 条的 `git grep` 与 AST 顶层符号唯一性脚本。
   - **查不过怎么办：** 删除旧位置的残留定义或 re-export，将所有调用方直接指向唯一定义模块。
2. **FC-2 零中间同步桥接：** 第 2 段引入 `DeclCheckCtx` 时，禁止在 `checkDeclRules` 闭包内保留 `let ctx` / `let activeCandidateSets` / `let instUndet` 等镜像变量再于调用前后与 `dc` 双向拷贝。
   - **怎么查：** `checkDeclRules` 函数体内 `let` 声明数必须为 **0**，且除 `const dc = createDeclCheckCtx(...)` 外不再声明任何状态容器。
   - **查不过怎么办：** 删除镜像局部变量，所有未拆出函数直接读写 `dc.state.*` / `dc.ledger.*`。
3. **FC-3 零新增模块级可变状态（E37 守卫）：** 搬到模块顶层的 13 个集合/表常量（§2.3 第 III 组）必须全部带 `ReadonlySet` / `ReadonlyMap` / `Readonly` 类型标注；全模块组除 `decl_check.ts` 原有的 `typedCore`（已在 `state_reset.ts:56` 豁免）及只读容器壳 `tyWriteAudit` / `probeInvariantCheck` 外，不得出现任何模块级 `let` 或运行期可写顶层容器。
   - **怎么查：** 跑 `node tools/state_guard.ts`（E37），断言扫描项与登记项仍为 15 项（复位 12、豁免 3），0 处不一致；第 2 段加跑 `regress --full --with-cli`。
   - **查不过怎么办：** 若误引入模块级可变状态，立即迁回 `DeclCheckCtx` 对应分组；禁止在未请示用户的情况下往 `STATE_REGISTRY` 新增豁免或复位项。
4. **FC-4 `DeclCheckCtx` 防杂物袋硬上限：** `DeclCheckCtx` 顶层只允许 `in`、`ledger`、`state`、`cache` 四个分组，叶字段总数 **≤32**（设计值 30）；单函数/单模块私有的局部状态（§2.3 第 IV 组 9 项）、编译期常量（§2.3 第 III 组 13 项）及函数回调指针一律禁止放进 `DeclCheckCtx`。
   - **怎么查：** 审查 `decl_check/context.ts` 中四个接口的属性总数与类型（不得含函数类型字段 `(...args) => ...`）。
   - **查不过怎么办：** 单模块私有表退回该模块函数局部变量；跨模块调用一律走静态 ES `import`。
5. **FC-5 探阶段纯性零退化：** 任何对 AST 节点字段（`ty` / `coerce` / `inst` / `ext` / `?.` 改写）及 `dc.ledger.*` 的写入，必须且只能经 `context.ts` 的 `effect(dc, () => ...)` 执行；`probeGuard`（`unprovable.ts`）必须完整挂载对 `dc.ledger` 全部 9 项（8 个容器方法拦截 + `instUndet` 身份比对）、`dc.state.newStackOperand`、`skipEvents()` 及全文件 `Expr` 节点 `ty`/`coerce`/`inst` 的快照校验。
   - **怎么查：** 跑 `node tests/core/typed_core_tests.ts`（含 `probeInvariantCheck.on = true` 用例）与 `node tools/ty_audit.ts --gate`（E36 写入冲突 = 0），并人工核对 `unprovable.ts` 的 `probeGuard` 监控列表与 `DeclCheckLedger` 的 9 个字段一一对应。
   - **查不过怎么办：** 将绕过 `effect()` 的写入收回关口函数，补齐 `probeGuard` 漏监字段。
6. **FC-6 栈式状态成对恢复：** `dc.state` 的 `ctx`、`activeCandidateSets`、`settleCover`、`pendingUnprovable`、`newStackOperand` 在每一处进入子作用域前保存旧值，退出时原样恢复（其中 `inSettleExtent` 与 `check` 必须保留 `try ... finally`）。
   - **怎么查：** `git grep -n 'dc\.state\.' compiler/src/verify/decl_check/` 逐处核对每个赋值点都有成对恢复。
   - **查不过怎么办：** 补齐 `saved` 保存与恢复（异常路径用 `try ... finally`）。
7. **FC-7 行为与诊断次序完全不变：** 每一段相对上一段、以及第 5 段相对基准 `e97a8c34`，全仓 `.jn`/`.jni` 检查结论与诊断完全一致，`skip()` 四类计数不变。
   - **怎么查：** `node tools/impact_scan.ts "$PREV" "$CUR"` 四项差异全为 `0`；`node tools/skip_gate.ts --census` 四类计数与基准 `e97a8c34` 完全相同。
   - **查不过怎么办：** 立即回查当段 `checkDeclRules` 编排顺序或惰性求值顺序，消除差异前禁止提交或进入下一段。
8. **FC-8 模块依赖方向守卫：** 除 `call_sig.ts ↔ synth.ts`（及 `R1` 若取 B 时的 `check.ts ↔ stmt_check.ts`）外，其余所有模块严禁出现逆层序的反向 `import`；互递归对的两个模块顶层严禁在模块加载期调用对方导出的函数。
   - **怎么查：** 按 §3.2 层序表对 `compiler/src/verify/decl_check/*.ts` 的 `import` 声明跑拓扑序断言脚本，逆向边只允许命中已声明的互递归对。
   - **查不过怎么办：** 将被下层需要的纯基础查询下沉至对应下层模块，消除意外环依赖。
9. **FC-9 检查耗时不回退（E38 守卫）：** `dc` 全程以单对象引用传参（禁止 `{ ...dc }` 展开拷贝）；`settleCover`（`D107`）与 `constValCache` 缓存命中逻辑不变。
   - **怎么查：** 每段跑 `node tools/check_perf_guard.ts`，`opt16`（≤3s）、`add500`（≤2s）、`meth400`（≤5s）全部通过，且耗时相对 §1.1 基线（`0.40s / 0.65s / 1.38s`）无量级退化。
   - **查不过怎么办：** 排查是否在热路径引入了对象浅拷贝或重复 AST 遍历（如 `probeExprs` / `settleCover` 被意外重置）。

---

## 8. 风险、顺带发现与待裁定

### 8.1 顺带发现（按交接单纪律不顺手修，仅在此记录供验收线决定是否登记台账）

1. **`StructDecl` 不变式检查中 `activeCandidateSets` 与 `ctx.typeParamSets` 不对称（`decl_check.ts:9421`–`:9431`）：** `visitFn`（`:9370`）与 `ClosureExpr`（`:8454`）在切换 `ctx` 时都同步设置了 `activeCandidateSets = ctx.typeParamSets`，但 `StructDecl` 的 `invariant` 子句检查（`:9422`）只切换了 `ctx`，未同步设置 `activeCandidateSets`。若泛型结构体的 `typeParams` 带类型集约束且在 `invariant` 内触发 `satisfiesTrait` / `implBoundFailures`，会读到外层空的 `activeCandidateSets`。本次拆分按“行为完全不变”铁律原样保留两字段独立读写，建议另行核实登记。
2. **`compiler/tools/state_scan.ts:153,:229` 在原生 Windows Node 下的路径分隔符不匹配：** `listTs` 用 `node:path` 的 `join` 生成反斜杠路径（`F:\...`），而 TypeScript `program.getSourceFiles()` 的 `sf.fileName` 为正斜杠（`F:/...`），导致 `files.includes(sf.fileName)` 在 Windows 原生环境下恒假、扫出 0 项（Linux 远程会话机无此问题）。本次不改工具代码，仅记录备查。

### 8.2 待裁定项（一次列完）

| 编号 | 待裁定问题 | 候选选项 | 建议与理由 |
| :--- | :--- | :--- | :--- |
| **`R1`** | 核心定型（`synth`/`sigOf`）与双向核对（`check`/`stmtCheck`）的拆分粒度 | **A（推荐）：** `call_sig.ts`（~846 行）与 `synth.ts`（~684 行）拆开（保留全图唯一一对 ESM 函数提升互递归）；`check` 与 `stmtCheck` 合留在 `check.ts`（~1,852 行，与 `synth.ts` 单向无环）。<br/>**B：** 在 A 基础上再将 `stmtCheck` / `blockLits` 从 `check.ts` 拆为 `stmt_check.ts`（`check.ts` ~1,440 行 ↔ `stmt_check.ts` ~410 行，全图共两对互递归）。<br/>**C：** 将 `call_sig` 与 `synth` 也合为单文件 `synth.ts`（~1,530 行），使全套 16 个文件 **100% 纯 DAG 零环**。 | **建议 A**：所有模块均控制在 1,900 行以内（不到 `gen.ts` 3,789 行的一半），“调用签名 / 表达式定型 / 双向核对”三者边界最清晰，且跨文件互递归压缩到唯一一处 `sigOf ↔ synth`。 |
| **`R2`** | 上下文对象 `DeclCheckCtx` 的形态 | **A（推荐）：** 单根 `interface DeclCheckCtx`，内分 `{ in, ledger, state, cache }` 四个只读子对象（总叶字段 ≤32，不用 `class private` 字段）。<br/>**B：** 单层扁平对象（30 个字段直接平铺在 `dc` 顶层）。<br/>**C：** 不建根对象，按子系统把 `(inCtx, ledger, state)` 作为多个独立形参在 200+ 个函数间传递。 | **建议 A**：单参 `dc` 保持函数签名精简；四分组把“只读输入 / 受 `probeGuard` 审计的效应账本 / 栈式状态 / 幂等缓存”在类型层隔离，既防杂物袋化，又保持 `patch_census` 的 `K = 0`。 |
| **`R3`** | 是否在第 1 段同步扩展 `docs/tests/patch_census.py` 扫描 `verify/decl_check/*.ts` | **A（推荐）：** 第 1 段同批修改 `patch_census.py`，当 `src/verify/decl_check/` 存在时自动将其下全部 `.ts` 纳入统计。<br/>**B：** 不改 `patch_census.py`。 | **建议 A**：不改会导致搬出代码脱离补丁普查视野、统计失真；改后每段 `**合计**` 行可直接作为 `S/T/R/W/K/G` 零增量守恒门禁。 |
| **`R4`** | 编码任务的分段提交粒度 | **A（推荐）：** 按 §6 分 **5 段**提交（顶层 → 上下文+CTFE/约束 → 字面量/兼容/算符 → 调用/定型/可证性/模式 → 核对核心/声明规则/架构图纸），每段独立过 `impact_scan` 零差异与 `regress`。<br/>**B：** 合并为 **3 段**提交（第 1 段顶层、第 2 段上下文+下中层、第 3 段定型+核对+收尾）。 | **建议 A**：每段搬迁约 1,100～2,600 行，单批 diff 聚焦、评审成本低，且符合 SOP §6 第 8 条按子段跨会话交接的节奏。 |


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
