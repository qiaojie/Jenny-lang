// ============================================================================
// forbid —— C2.2 禁用语法与 E0105 的码和修复句；S4 增 E0110 / E0111 / E0223
// 解析器在恢复时直接引用这里，避免 frontend 再去依赖 verify/。
// ============================================================================

export const E0101 = "E0101_FORBIDDEN_REF_SYNTAX";
export const E0102 = "E0102_FORBIDDEN_LET_BINDING";
export const E0103 = "E0103_FORBIDDEN_RUST_CAST_AS";
export const E0104 = "E0104_MISSING_FUNCTION_IMPLEMENTATION";
export const E0105_JN = "E0105_JN_PARSE_ERROR";
export const E0105_JNI = "E0105_JNI_PARSE_ERROR";
export const E0107 = "E0107_FORBIDDEN_RUST_OPTION_RESULT";
export const E0108 = "E0108_MISSING_ENSURES_FIELD_MUTATION";
export const E0110 = "E0110_FORBIDDEN_COLONCOLON_PATH";
export const E0111 = "E0111_FORBIDDEN_FN_STYLE_DROP";
export const E0112 = "E0112_UNKNOWN_ATTRIBUTE";
export const E0113 = "E0113_PIPE_MULTIPLE_PLACEHOLDERS";
export const E0114 = "E0114_BLUEPRINT_SIGNATURE_MISMATCH";
export const E0115 = "E0115_PUB_ITEM_NOT_IN_BLUEPRINT";
export const E0116 = "E0116_NUMERIC_MEMBER_ACCESS";
export const E0117 = "E0117_VARIADIC_TYPE_PARAM_NOT_ALLOWED";
export const E0118 = "E0118_PRIVATE_ITEM_IN_BLUEPRINT";
export const E0119 = "E0119_MULTILINE_STRING_INDENT";
export const E0223 = "E0223_OWN_REPEATED";
export const W0304 = "W0304_AMBIGUOUS_NULLABLE_ELEMENT";
export const E0501 = "E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE";

export const FIX_E0101 = "删掉 `&` / `&mut`。只读借用直接写类型或 self，要改就写 mut。";
export const FIX_E0102 = "绑定改用 val 或 var。条件里的模式写 if x is Pattern。";
export const FIX_E0103 = "不要写 x as T。改成 x.as<T>() 或 x.try_as<T>()。";
export const FIX_E0104 = "在同名 .jn 里补上这个 pub fn / pkg fn 的函数体。";
export const FIX_E0105 = "按这条诊断补上缺失的记号，或删掉非法记号。";
export const FIX_E0107 = "可空写 T?，失败写 T ! E。不要写 Option 或 Result。";
export const FIX_E0110 = "路径分隔符已统一为 `.`：把 `::` 改成 `.`（如 `RingError.Full`、`import std.io.{read}`）。";
export const FIX_E0111 = "释放写成语句 `drop x`，不要写 `drop(x)`。";
/** W0304 的修复句按实际写法生成（rd_parser 的 warnBareNullableElem）；这里只放通用部分 */
export const FIX_W0304 = "元素可空写 [](T?)（数组 [N](T?)）；要可空的切片写 []? T（数组 [N]? T）。";
export const FIX_E0105_NULLABLE_HEAD = "数组构造头命名的是被构造的值，不能是可空类型：去掉 `?`，写 [N]T { … }。";
export const FIX_E0112 = "属性以 next/09 属性登记表为准：检查拼写、附着位置（函数 / 结构体 / static 声明）与参数形态。";
export const FIX_E0113 = "每个管道右侧至多一个 `_` 占位：删去多余的 `_`，左端值只注入一个实参位。";
export const FIX_E0223 = "`own` 只写一次。";
export const FIX_E0501 = "禁通配符导入：写具名导入 import a.b.{x, y}；包模式下被 import 的模块及 module 声明需要配对的 .jni/.jn 文件。";
export const FIX_E0108 = "这个 pub fn (mut self) 改了字段。在签名上加 ensures，写明字段怎么变。";
export const FIX_E0116 = "元组分量请改写为 `t.p0` / `t.p1`（按位置命名为 `p0, p1, ...`）；数组 / 切片下标请改写为 `a[0]`。";
export const FIX_E0117 = "类型参数包 `<...T>` 与包字段 `...p: T` 第一步仅限 `@builtin` 内建蓝图，用户代码请改用固定类型形参或元组类型 `(A, B)`。";
export const FIX_E0118 = "给 .jni 蓝图中的顶层声明加上 pub 或 pkg 可见性修饰符，或将模块内私有声明移至配对的 .jn 实现文件。";
export const FIX_E0119 = "将多行反引号字符串的闭合反引号置于独立新行，并使所有非空正文行以闭合反引号前的空白（空格/制表符逐字节一致）作为精确前缀，或将闭合反引号左移至合适缩进列。";

/** 词法/语法诊断的码。`.jni` 与 `.jn` 分开；其余路径按实现文件计。 */
export function parseErrorCode(file: string): typeof E0105_JNI | typeof E0105_JN {
  return file.endsWith(".jni") ? E0105_JNI : E0105_JN;
}
