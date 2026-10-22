// ============================================================================
// core_ast —— C2.1 的 Core 子集
// 控制流收成 branch / loop / island。branch 的 fallthrough 表示
// 还有一条不进入任何臂的路径（无 else 的 if、guard、catch）。
// 本文件不 import 语法注册表，避免和 syntax/feature.ts 成环。
// ============================================================================

import type { SourceSpan } from "../frontend/span.ts";

export type ParamMode = "mut" | "own" | null;

export type CoreType =
  | { readonly kind: "name"; readonly name: string; readonly args: readonly CoreType[] }
  | { readonly kind: "star"; readonly inner: CoreType }
  | { readonly kind: "nullable"; readonly inner: CoreType }
  | { readonly kind: "slice"; readonly elem: CoreType }
  | { readonly kind: "array"; readonly elem: CoreType }
  | { readonly kind: "tuple"; readonly items: readonly CoreType[] }
  | { readonly kind: "unknown" };

export interface CoreArg {
  readonly mode: ParamMode;
  readonly expr: CoreExpr;
  readonly span: SourceSpan;
}

export type CoreExpr =
  | { readonly kind: "ident"; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "self"; readonly span: SourceSpan }
  | { readonly kind: "literal"; readonly span: SourceSpan }
  | { readonly kind: "own"; readonly inner: CoreExpr; readonly span: SourceSpan }
  | { readonly kind: "call"; readonly callee: CoreExpr; readonly args: readonly CoreArg[]; readonly span: SourceSpan }
  | { readonly kind: "field"; readonly target: CoreExpr; readonly name: string; readonly span: SourceSpan }
  | { readonly kind: "seq"; readonly exprs: readonly CoreExpr[]; readonly span: SourceSpan }
  | { readonly kind: "struct"; readonly typeName: string; readonly fields: readonly CoreExpr[]; readonly span: SourceSpan }
  | { readonly kind: "alloc"; readonly typeName: string; readonly fields: readonly CoreExpr[]; readonly span: SourceSpan }
  | {
      readonly kind: "branch";
      readonly cond: CoreExpr;
      readonly arms: readonly (readonly CoreStmt[])[];
      /** 真：还有一条保持进入时状态的落空路径 */
      readonly fallthrough: boolean;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "loop";
      readonly cond: CoreExpr | null;
      readonly body: readonly CoreStmt[];
      readonly label: string | null;
      readonly span: SourceSpan;
    }
  | { readonly kind: "island"; readonly body: readonly CoreStmt[]; readonly span: SourceSpan }
  | {
      /** `left ?? return/break/continue`：失败边投递到目标，成功边还原现场 */
      readonly kind: "coalesce";
      readonly left: CoreExpr;
      readonly form: "return" | "break" | "continue";
      readonly value: CoreExpr | null;
      readonly label: string | null;
      readonly span: SourceSpan;
    }
  | {
      /** `left |> callee(args)`：left 依被调首参的模式消费 */
      readonly kind: "pipe";
      readonly left: CoreExpr;
      readonly callee: CoreExpr;
      readonly args: readonly CoreArg[];
      readonly span: SourceSpan;
    }
  | { readonly kind: "opaque"; readonly span: SourceSpan };

export type CoreStmt =
  | {
      readonly kind: "bind";
      readonly name: string;
      readonly mutable: boolean;
      /** 模式上的 own（`val own x = ...`），与 init 里的 OwnExpr 一样是移交 */
      readonly consuming: boolean;
      readonly ty: CoreType | null;
      readonly init: CoreExpr;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: "assign";
      readonly base: string;
      readonly fields: readonly string[];
      readonly indexed: boolean;
      readonly indexes: readonly CoreExpr[];
      readonly value: CoreExpr;
      readonly span: SourceSpan;
    }
  | { readonly kind: "return"; readonly value: CoreExpr | null; readonly span: SourceSpan }
  | { readonly kind: "raise"; readonly value: CoreExpr | null; readonly span: SourceSpan }
  | { readonly kind: "break"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "continue"; readonly label: string | null; readonly span: SourceSpan }
  | { readonly kind: "expr"; readonly expr: CoreExpr; readonly span: SourceSpan }
  | { readonly kind: "block"; readonly stmts: readonly CoreStmt[]; readonly span: SourceSpan };

export interface CoreParam {
  readonly name: string;
  readonly isSelf: boolean;
  readonly mode: ParamMode;
  readonly ty: CoreType | null;
  readonly span: SourceSpan;
}

export interface CoreFn {
  readonly name: string;
  readonly owner: string | null;
  readonly isDrop: boolean;
  readonly params: readonly CoreParam[];
  readonly ret: CoreType | null;
  readonly body: CoreStmt;
  readonly span: SourceSpan;
}

export interface StructInfo {
  readonly name: string;
  readonly fields: readonly { readonly name: string; readonly ty: CoreType }[];
}

export interface FnSig {
  readonly params: readonly {
    readonly name: string;
    readonly isSelf: boolean;
    readonly mode: ParamMode;
    readonly ty: CoreType | null;
  }[];
  readonly ret: CoreType | null;
}

export interface DesugarResult {
  readonly structs: ReadonlyMap<string, StructInfo>;
  /** enum / error 名 → 各变体的负载类型列表（tuple 负载多类型，record 负载取字段类型） */
  readonly enums: ReadonlyMap<string, readonly (readonly CoreType[])[]>;
  readonly sigs: ReadonlyMap<string, FnSig>;
  readonly userDrop: ReadonlySet<string>;
  readonly fns: readonly CoreFn[];
}
