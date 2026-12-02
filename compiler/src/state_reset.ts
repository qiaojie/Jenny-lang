// ============================================================================
// state_reset —— 编译器模块级状态的统一复位入口与登记表（T-20261114-compiler-state-reset）
//
// 背景：同一进程里连续检查多个文件（工具、语料交叉校验）时，模块级的可变状态（计数器、累加器、“本次检查的上下文”、惰性缓存）
// 可能把上一次检查的残留带进下一次。统一做法：`checkFile` / `frontendRun` 每次检查开头调 `resetCompilerState()`，
// 把全部登记为“复位”的状态回到刚加载模块时的初值——进程内连续检查与逐条起新进程因此等价（语料交叉校验的前提）。
//
// 登记表 `STATE_REGISTRY` 是单一登记处，每一项是下面两种之一：
//   reset   所属模块导出一个复位函数；登记表里同时写函数名和函数引用，`resetCompilerState()` 逐个调用这些引用；
//           守卫（tools/state_guard.ts，regress E37）核对复位函数体里确实写到了登记的每个变量。
//   exempt  不复位，必须写理由（目前只有“以 AST / 包对象为键的 WeakMap / WeakSet”，见各项理由）。
// tools/state_scan.ts 自动扫描 `compiler/src` 的模块级可变状态，与本表逐项比对：扫到了没登记、登记了已不存在，都使 E37 变红。
// **新增模块级可变状态时：在所属模块导出复位函数（初值与声明处一致）、在这里登记；不需要复位的写理由豁免。**
//
// 登记键是“相对 src 的路径#变量名”；`vars` 里的名字与扫描键一致。复位后的初值必须与声明处的初值完全相同。
// ============================================================================

import { resetBorrowCfgState } from "./verify/borrow_cfg/build.ts";
import { resetBoundsProverState } from "./verify/bounds_prover.ts";
import { resetSkipAuditState } from "./verify/skip_audit.ts";
import { resetTypeNamesState } from "./sema/type_names.ts";
import { resetParserRegistry } from "./frontend/rd_parser.ts";
import { resetStampJournalState } from "./core/ast.ts";

export interface StateRegistration {
  /** 相对 `compiler/src` 的文件路径 */
  readonly file: string;
  /** 本文件里登记的变量名（与扫描键 `<file>#<变量>` 的后半一致） */
  readonly vars: readonly string[];
  readonly kind: "reset" | "exempt";
  /** kind = reset：复位函数的名字（守卫在 `file` 里按名字找函数、核对它写到了 `vars`）与函数引用（`resetCompilerState` 调的就是它） */
  readonly resetName?: string;
  readonly reset?: () => void;
  /** kind = exempt：为什么不复位 */
  readonly reason: string;
}

/** 以 AST / 包对象为键的 WeakMap / WeakSet 的共同理由：不复位反而更对 */
const WEAK_BY_PER_CHECK_OBJECT =
  "以每次检查新解析出的 AST / 包对象为键的弱引用表：每次 `checkFile` 都重新 `loadFile` / `loadPackage`，键是全新对象，上一次的条目不会被命中，随键一起被回收；" +
  "且不能清空——同一进程里“检查 → 生成 → 运行”之间可能穿插别的检查，清空会断开降级结果与已定型标记的对应";

export const STATE_REGISTRY: readonly StateRegistration[] = [
  { file: "verify/skip_audit.ts", vars: ["events", "probeDepth"], kind: "reset", resetName: "resetSkipAuditState", reset: resetSkipAuditState, reason: "" },
  { file: "verify/bounds_prover.ts", vars: ["SEQ"], kind: "reset", resetName: "resetBoundsProverState", reset: resetBoundsProverState, reason: "" },
  { file: "sema/type_names.ts", vars: ["activeNames"], kind: "reset", resetName: "resetTypeNamesState", reset: resetTypeNamesState, reason: "" },
  {
    file: "verify/borrow_cfg/build.ts",
    vars: ["opaquePaths", "chainRefs", "enumNames", "selfAlias", "typeAliases", "declIdx", "narrowSeq"],
    kind: "reset",
    resetName: "resetBorrowCfgState",
    reset: resetBorrowCfgState,
    reason: "",
  },
  { file: "frontend/rd_parser.ts", vars: ["defaultRegistry"], kind: "reset", resetName: "resetParserRegistry", reset: resetParserRegistry, reason: "" },
  { file: "core/ast.ts", vars: ["stampJournal"], kind: "reset", resetName: "resetStampJournalState", reset: resetStampJournalState, reason: "" },
  { file: "core/lower.ts", vars: ["memo"], kind: "exempt", reason: WEAK_BY_PER_CHECK_OBJECT },
  { file: "verify/decl_check.ts", vars: ["typedCore"], kind: "exempt", reason: WEAK_BY_PER_CHECK_OBJECT },
  { file: "resolve/stamp_package.ts", vars: ["stamped"], kind: "exempt", reason: WEAK_BY_PER_CHECK_OBJECT },
];

/** 把全部登记为“复位”的模块级状态回到刚加载时的初值。`frontendRun` 每次检查开头调用。 */
export function resetCompilerState(): void {
  for (const e of STATE_REGISTRY) if (e.kind === "reset") e.reset!();
}
