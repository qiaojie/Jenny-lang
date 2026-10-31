// ============================================================================
// sema/builtins —— C3.1 内建签名表
// 依据 surface/03_stdlib_surface.md（String / str / literal / Vec / SlotBuf）与
// core/01_types.md（标量 .to_string()、.take()、[]T.len）登记：
//   - 方法按 "类型名.方法名" 键入；关联函数按 "a.b" 路径键入；
//   - 模态签名照抄规范（self / mut self / own item），返回视图来源供 C3.2 用；
//   - 泛型宿主（Vec<T> / SlotBuf<T> / SlotPut<T>）以签名 typeParams 代换实参。
// `print` 不在表内：按 M2 §7 Q3 裁定当未解析被调处理。
// ============================================================================

import type { CoreType, FnSig, ParamMode } from "../hir/core_ast.ts";

const name = (n: string, args: readonly CoreType[] = []): CoreType => ({ kind: "name", name: n, args });
const nullable = (inner: CoreType): CoreType => ({ kind: "nullable", inner });
const slice = (elem: CoreType): CoreType => ({ kind: "slice", elem });
const T = (): CoreType => name("T");
const i64 = (): CoreType => name("i64");
const u64 = (): CoreType => name("u64");
const bool = (): CoreType => name("bool");
const str = (): CoreType => name("str");

export interface BuiltinSig {
  readonly sig: FnSig;
  /** 返回视图源："selfIn"=接收者带入视图源 / "selfPlace"=接收者自身位置；非视图返回为 null */
  readonly retView: "selfIn" | "selfPlace" | null;
  readonly doc: string; // 规范出处
}

const sig = (
  params: readonly { name: string; isSelf?: boolean; mode?: ParamMode; ty: CoreType }[],
  ret: CoreType | null,
  retView: BuiltinSig["retView"] = null,
  doc = "",
  typeParams: readonly string[] = [],
): BuiltinSig => ({
  sig: {
    typeParams,
    params: params.map((p) => ({ name: p.name, isSelf: p.isSelf === true, mode: p.mode ?? null, ty: p.ty })),
    ret,
  },
  retView,
  doc,
});

const selfP = (ty: CoreType, mode: ParamMode = null) => ({ name: "self", isSelf: true, mode, ty });

const methods: [string, BuiltinSig][] = [
      // ---- Vec<T>（surface/03 §2）----
      ["Vec.push", sig([selfP(name("Vec", [T()]), "mut"), { name: "item", mode: "own", ty: T() }], null, null, "surface/03 §2", ["T"])],
      ["Vec.pop", sig([selfP(name("Vec", [T()]), "mut")], nullable(T()), null, "surface/03 §2", ["T"])],
      ["Vec.len", sig([selfP(name("Vec", [T()]))], i64(), null, "surface/03 §2", ["T"])],
      ["Vec.cap", sig([selfP(name("Vec", [T()]))], i64(), null, "surface/03 §2", ["T"])],
      ["Vec.is_empty", sig([selfP(name("Vec", [T()]))], bool(), null, "surface/03 §2", ["T"])],
      ["Vec.clear", sig([selfP(name("Vec", [T()]), "mut")], null, null, "surface/03 §2", ["T"])],
      ["Vec.reserve", sig([selfP(name("Vec", [T()]), "mut"), { name: "additional", ty: i64() }], null, null, "surface/03 §2", ["T"])],
      ["Vec.truncate", sig([selfP(name("Vec", [T()]), "mut"), { name: "len", ty: i64() }], null, null, "surface/03 §2", ["T"])],
      ["Vec.insert", sig([selfP(name("Vec", [T()]), "mut"), { name: "index", ty: i64() }, { name: "item", mode: "own", ty: T() }], null, null, "surface/03 §2", ["T"])],
      ["Vec.remove", sig([selfP(name("Vec", [T()]), "mut"), { name: "index", ty: i64() }], T(), null, "surface/03 §2", ["T"])],
      ["Vec.get", sig([selfP(name("Vec", [T()])), { name: "i", ty: i64() }], T(), null, "surface/03 §2", ["T"])],
      ["Vec.get_opt", sig([selfP(name("Vec", [T()])), { name: "i", ty: i64() }], nullable(T()), null, "surface/03 §2", ["T"])],
      ["Vec.as_slice", sig([selfP(name("Vec", [T()]))], slice(T()), "selfPlace", "surface/03 §2", ["T"])],
      ["Vec.to_string", sig([selfP(name("Vec", [T()]))], name("String"), null, "core/01 §3.1", ["T"])],

      // ---- SlotBuf<T>（surface/03 §3）----
      ["SlotBuf.put", sig([selfP(name("SlotBuf", [T()]), "mut"), { name: "x", mode: "own", ty: T() }], name("SlotPut", [T()]), null, "surface/03 §3", ["T"])],
      ["SlotBuf.take", sig([selfP(name("SlotBuf", [T()]), "mut"), { name: "idx", ty: i64() }], nullable(T()), null, "surface/03 §3", ["T"])],
      ["SlotBuf.is_occupied", sig([selfP(name("SlotBuf", [T()])), { name: "idx", ty: i64() }], bool(), null, "surface/03 §3", ["T"])],
      ["SlotBuf.len", sig([selfP(name("SlotBuf", [T()]))], i64(), null, "surface/03 §3", ["T"])],
      ["SlotBuf.cap", sig([selfP(name("SlotBuf", [T()]))], i64(), null, "surface/03 §3", ["T"])],

      // ---- String（surface/03 §4）----
      ["String.as_str", sig([selfP(name("String"))], str(), "selfPlace", "surface/03 §4")],
      ["String.slice", sig([selfP(name("String")), { name: "start", ty: i64() }, { name: "len", ty: i64() }], str(), "selfPlace", "surface/03 §4")],
      ["String.sub_string", sig([selfP(name("String")), { name: "start", ty: i64() }, { name: "len", ty: i64() }], name("String"), null, "surface/03 §4")],
      ["String.push_str", sig([selfP(name("String"), "mut"), { name: "s", ty: str() }], null, null, "surface/03 §4")],
      ["String.clear", sig([selfP(name("String"), "mut")], null, null, "surface/03 §4")],
      ["String.len", sig([selfP(name("String"))], i64(), null, "surface/03 §4")],
      ["String.is_empty", sig([selfP(name("String"))], bool(), null, "surface/03 §4")],
      ["String.hash", sig([selfP(name("String"))], u64(), null, "surface/03 §4")],
      ["String.get_literal", sig([selfP(name("String"))], nullable(name("literal")), null, "surface/03 §4")],
      ["String.create_literal", sig([selfP(name("String"))], name("literal"), null, "surface/03 §4")],
      ["String.to_string", sig([selfP(name("String"))], name("String"), null, "core/01 §3.1")],
      ["String.eq", sig([selfP(name("String")), { name: "other", ty: name("String") }], bool(), null, "surface/03 §4")],

      // ---- str（surface/03 §4）----
      ["str.len", sig([selfP(str())], i64(), null, "surface/03 §4")],
      ["str.is_empty", sig([selfP(str())], bool(), null, "surface/03 §4")],
      ["str.hash", sig([selfP(str())], u64(), null, "surface/03 §4")],
      ["str.slice", sig([selfP(str()), { name: "start", ty: i64() }, { name: "len", ty: i64() }], str(), "selfIn", "surface/03 §4")],
      ["str.get_literal", sig([selfP(str())], nullable(name("literal")), null, "surface/03 §4")],
      ["str.create_literal", sig([selfP(str())], name("literal"), null, "surface/03 §4")],
      ["str.to_string", sig([selfP(str())], name("String"), null, "surface/03 §4")],
      ["str.eq", sig([selfP(str()), { name: "other", ty: str() }], bool(), null, "surface/03 §4")],
      ["str.as_str", sig([selfP(str())], str(), "selfIn", "surface/03 §4")],

      // ---- literal（core/01 §3.1）----
      ["literal.hash", sig([selfP(name("literal"))], u64(), null, "core/01 §3.1")],
      ["literal.len", sig([selfP(name("literal"))], i64(), null, "core/01 §3.1")],
      ["literal.is_empty", sig([selfP(name("literal"))], bool(), null, "core/01 §3.1")],
      ["literal.to_string", sig([selfP(name("literal"))], name("String"), null, "core/01 §3.1")],

      // ---- []T 切片（surface/03 §2，Q2 裁定 len 为方法）----
      ["[]T.len", sig([selfP(slice(T()))], i64(), null, "surface/03 §2", ["T"])],
      ["[]T.is_empty", sig([selfP(slice(T()))], bool(), null, "surface/03 §2", ["T"])],
      ["[]T.slice", sig([selfP(slice(T())), { name: "start", ty: i64() }, { name: "len", ty: i64() }], slice(T()), "selfIn", "surface/03 §2", ["T"])],
      ["[]T.get", sig([selfP(slice(T())), { name: "i", ty: i64() }], T(), null, "surface/03 §2", ["T"])],
      ["[]T.get_opt", sig([selfP(slice(T())), { name: "i", ty: i64() }], nullable(T()), null, "surface/03 §2", ["T"])],
      ["[]T.to_string", sig([selfP(slice(T()))], name("String"), null, "core/01 §3.1", ["T"])],
];

/** 标量 / bool / char 的 .to_string()：core/01 §3.1“标量与 bool 有 to_string” */
const SCALAR_TO_STRING = new Set([
  "i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize", "f32", "f64", "bool", "char",
]);
for (const s of SCALAR_TO_STRING) {
  methods.push([`${s}.to_string`, sig([selfP(name(s))], name("String"), null, "core/01 §3.1")]);
}

export const BUILTIN_METHODS: ReadonlyMap<string, BuiltinSig> = new Map(methods);

/** 关联函数 `Type.method(...)`（无接收者） */
export const BUILTIN_FUNCS: ReadonlyMap<string, BuiltinSig> = new Map([
  ["Vec.new", sig([], name("Vec", [{ kind: "unknown" }]), null, "surface/03 §2")],
  ["Vec.with_capacity", sig([{ name: "cap", ty: i64() }], name("Vec", [{ kind: "unknown" }]), null, "surface/03 §2")],
  ["SlotBuf.new", sig([{ name: "cap", ty: i64() }], name("SlotBuf", [{ kind: "unknown" }]), null, "surface/03 §3")],
  ["String.from_str", sig([{ name: "s", ty: str() }], name("String"), null, "surface/03 §4")],
]);
