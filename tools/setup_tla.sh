#!/usr/bin/env bash
# ============================================================================
# setup_tla.sh —— 安装形式化验证线 TLA+ 轨的运行环境（Java + tla2tools.jar）
#
# 设计依据：docs/design/tools/formal_pipeline_integration_design.md §4.2（X6 / TLC 后端探测，
#           用户 2026-11-27 拍板 Q1：本地 JVM + tla2tools.jar 后端）
#
# 做的事（可重复执行，已装的部分自动跳过）：
#   1. Java：已有 java 且主版本 >= 11 则跳过；否则按顺序尝试
#        apt-get（openjdk-21-jre-headless）→ dnf / yum（java-21-openjdk-headless）→ brew（openjdk@21），
#      没有包管理器或没有 sudo 权限时，下载 Eclipse Temurin 21 JRE 压缩包到 <prefix>/jre（校验 sha256）。
#   2. tla2tools.jar：下载指定版本到 <prefix>/tla2tools-<版本>.jar，按内置表校验 sha256，
#      并把 <prefix>/tla2tools.jar 软链到该版本。
#   3. 环境变量：写 ~/.config/jenny/formal_env.sh（导出 TLA2TOOLS_JAR，用压缩包 JRE 时再导出
#      JAVA_HOME / PATH），并在 ~/.profile 与 ~/.bashrc 末尾各加一行 source（带标记，不重复加）。
#   4. 自检：在临时目录跑一个最小模型，要求 ① 正常模型 0 违例，② 撤回守卫的变异模型必报不变量违例。
#
# 用法：
#   bash tools/setup_tla.sh [选项]
#     --version <tag>      tla2tools 版本（默认 v1.8.0；可选 v1.7.4）
#     --prefix <dir>       安装目录（默认 ~/.local/share/tla）
#     --sha256 <hex>       自定义版本时提供 jar 的 sha256（不在内置表里的版本必须给）
#     --jre-tarball        不用系统包管理器，直接下载 Temurin JRE 压缩包（无 sudo 的机器用）
#     --skip-java          不处理 Java（只装 jar）
#     --no-profile         不改 ~/.profile / ~/.bashrc（只写 formal_env.sh）
#     --skip-selftest      跳过自检
#     --xmx <size>         自检时 JVM 最大堆（默认 512m）
# 依赖：bash、curl、sha256sum（或 shasum）、tar；压缩包 JRE 模式另需 node（解析 Adoptium API 的 JSON）。
# 二进制与 jar 均装在仓库外，不入库。
# ============================================================================
set -euo pipefail

VERSION="v1.8.0"
PREFIX="${HOME}/.local/share/tla"
CUSTOM_SHA=""
JRE_TARBALL=0
SKIP_JAVA=0
NO_PROFILE=0
SKIP_SELFTEST=0
XMX="512m"
MIN_JAVA=11

# 已核对的 tla2tools.jar sha256（2026-11-27 从 GitHub 发布页下载实测；v1.8.0 与 GitHub 资产 digest 一致）
known_sha() {
  case "$1" in
    v1.8.0) echo "67f9575c3b9ef7a0787b1bded34812862ffe79d711298e5a75b1a77720b19928" ;;
    v1.7.4) echo "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88" ;;
    *) echo "" ;;
  esac
}

log()  { printf '[setup_tla] %s\n' "$*"; }
warn() { printf '[setup_tla] 警告：%s\n' "$*" >&2; }
die()  { printf '[setup_tla] 失败：%s\n' "$*" >&2; exit 1; }
need_arg() { [ $# -ge 2 ] && [ -n "$2" ] || die "$1 需要参数"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --version) need_arg "$@"; VERSION="$2"; shift 2 ;;
    --prefix) need_arg "$@"; PREFIX="$2"; shift 2 ;;
    --sha256) need_arg "$@"; CUSTOM_SHA="$2"; shift 2 ;;
    --jre-tarball) JRE_TARBALL=1; shift ;;
    --skip-java) SKIP_JAVA=1; shift ;;
    --no-profile) NO_PROFILE=1; shift ;;
    --skip-selftest) SKIP_SELFTEST=1; shift ;;
    --xmx) need_arg "$@"; XMX="$2"; shift 2 ;;
    -h|--help) sed -n '2,29p' "$0"; exit 0 ;;
    *) die "未知参数：$1（--help 查看用法）" ;;
  esac
done

command -v curl >/dev/null || die "缺少 curl"
command -v tar >/dev/null || die "缺少 tar"
if command -v sha256sum >/dev/null; then SHA_CMD="sha256sum"
elif command -v shasum >/dev/null; then SHA_CMD="shasum -a 256"
else die "缺少 sha256sum / shasum"; fi
sha_of() { $SHA_CMD "$1" | awk '{print $1}'; }

OS="$(uname -s)"; ARCH="$(uname -m)"
mkdir -p "$PREFIX"
ENV_DIR="${HOME}/.config/jenny"
ENV_FILE="${ENV_DIR}/formal_env.sh"
JAVA_BIN=""
USE_TARBALL_JRE=0

# ---------------------------------------------------------------------------
# 1. Java
# ---------------------------------------------------------------------------
java_major() {  # $1 = java 可执行文件；输出主版本号，失败输出 0
  local v
  v="$("$1" -version 2>&1 | awk -F'"' '/version/ {print $2; exit}')" || true
  case "$v" in
    1.*) echo "${v#1.}" | cut -d. -f1 ;;
    "") echo 0 ;;
    *) echo "$v" | cut -d. -f1 | cut -d- -f1 | cut -d+ -f1 ;;
  esac
}

java_ok() {  # $1 = java 路径
  [ -n "$1" ] && [ -x "$1" ] || return 1
  local m; m="$(java_major "$1")"
  [ "${m:-0}" -ge "$MIN_JAVA" ] 2>/dev/null
}

can_sudo() { [ "$(id -u)" -eq 0 ] || sudo -n true 2>/dev/null; }
as_root() { if [ "$(id -u)" -eq 0 ]; then "$@"; else sudo -n "$@"; fi; }

install_jre_tarball() {
  command -v node >/dev/null || die "压缩包 JRE 模式需要 node 解析 Adoptium API（或改用系统包管理器安装 Java 11+）"
  local os arch
  case "$OS" in Linux) os=linux ;; Darwin) os=mac ;; *) die "压缩包 JRE 模式不支持系统 $OS" ;; esac
  case "$ARCH" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=aarch64 ;; *) die "压缩包 JRE 模式不支持架构 $ARCH" ;; esac
  local api="https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=${arch}&image_type=jre&os=${os}&vendor=eclipse"
  log "查询 Temurin 21 JRE（${os}/${arch}）……"
  local meta link sum name
  meta="$(curl -fsSL --retry 3 "$api")" || die "无法访问 Adoptium API"
  read -r link sum name < <(printf '%s' "$meta" | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      const p = JSON.parse(s)[0].binary.package; console.log(p.link, p.checksum, p.name);
    });') || die "无法解析 Adoptium API 返回"
  local tmp; tmp="$(mktemp -d)"
  log "下载 $name ……"
  curl -fsSL --retry 3 -o "$tmp/$name" "$link" || die "下载 JRE 失败"
  [ "$(sha_of "$tmp/$name")" = "$sum" ] || die "JRE sha256 不符（期望 $sum）"
  rm -rf "$PREFIX/jre.new" && mkdir -p "$PREFIX/jre.new"
  tar -xzf "$tmp/$name" -C "$PREFIX/jre.new" --strip-components=1
  rm -rf "$PREFIX/jre" && mv "$PREFIX/jre.new" "$PREFIX/jre" && rm -rf "$tmp"
  if [ -x "$PREFIX/jre/bin/java" ]; then JAVA_BIN="$PREFIX/jre/bin/java"
  elif [ -x "$PREFIX/jre/Contents/Home/bin/java" ]; then JAVA_BIN="$PREFIX/jre/Contents/Home/bin/java"
  else die "解压后找不到 java"; fi
  USE_TARBALL_JRE=1
}

if [ "$SKIP_JAVA" -eq 1 ]; then
  JAVA_BIN="$(command -v java || true)"
  log "按 --skip-java 跳过 Java 安装"
elif [ "$JRE_TARBALL" -eq 0 ] && java_ok "$(command -v java || true)"; then
  JAVA_BIN="$(command -v java)"
  log "已有 Java $(java_major "$JAVA_BIN")（$JAVA_BIN），跳过安装"
elif java_ok "$PREFIX/jre/bin/java"; then
  JAVA_BIN="$PREFIX/jre/bin/java"; USE_TARBALL_JRE=1
  log "已有压缩包 JRE（$JAVA_BIN），跳过安装"
else
  if [ "$JRE_TARBALL" -eq 0 ] && [ "$OS" = "Linux" ] && can_sudo; then
    if command -v apt-get >/dev/null; then
      log "apt-get 安装 openjdk-21-jre-headless ……"
      as_root env DEBIAN_FRONTEND=noninteractive apt-get update -qq
      as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openjdk-21-jre-headless
    elif command -v dnf >/dev/null; then
      log "dnf 安装 java-21-openjdk-headless ……"; as_root dnf install -y -q java-21-openjdk-headless
    elif command -v yum >/dev/null; then
      log "yum 安装 java-21-openjdk-headless ……"; as_root yum install -y -q java-21-openjdk-headless
    fi
  elif [ "$JRE_TARBALL" -eq 0 ] && [ "$OS" = "Darwin" ] && command -v brew >/dev/null; then
    log "brew 安装 openjdk@21 ……"; brew install openjdk@21
    java_ok "$(brew --prefix openjdk@21)/bin/java" && JAVA_BIN="$(brew --prefix openjdk@21)/bin/java"
  fi
  if [ -z "$JAVA_BIN" ] && [ "$JRE_TARBALL" -eq 0 ] && java_ok "$(command -v java || true)"; then
    JAVA_BIN="$(command -v java)"
  fi
  if [ -z "$JAVA_BIN" ]; then
    [ "$JRE_TARBALL" -eq 1 ] || warn "系统包管理器不可用或无 sudo，改为下载 Temurin JRE 压缩包"
    install_jre_tarball
  fi
  log "Java 就绪：$("$JAVA_BIN" -version 2>&1 | head -1)（$JAVA_BIN）"
fi
if [ "$SKIP_JAVA" -eq 0 ]; then
  java_ok "$JAVA_BIN" || die "Java 主版本须 >= $MIN_JAVA（当前：${JAVA_BIN:-无}）"
fi

# ---------------------------------------------------------------------------
# 2. tla2tools.jar
# ---------------------------------------------------------------------------
EXPECT_SHA="$CUSTOM_SHA"
[ -n "$EXPECT_SHA" ] || EXPECT_SHA="$(known_sha "$VERSION")"
[ -n "$EXPECT_SHA" ] || die "版本 $VERSION 不在内置校验表里，请用 --sha256 提供期望值"
JAR="$PREFIX/tla2tools-${VERSION}.jar"
if [ -f "$JAR" ] && [ "$(sha_of "$JAR")" = "$EXPECT_SHA" ]; then
  log "已有 $JAR（sha256 一致），跳过下载"
else
  url="https://github.com/tlaplus/tlaplus/releases/download/${VERSION}/tla2tools.jar"
  log "下载 tla2tools.jar $VERSION ……"
  curl -fsSL --retry 3 -o "$JAR.part" "$url" || die "下载失败：$url"
  got="$(sha_of "$JAR.part")"
  [ "$got" = "$EXPECT_SHA" ] || { rm -f "$JAR.part"; die "tla2tools.jar sha256 不符（期望 $EXPECT_SHA，实际 $got）"; }
  mv "$JAR.part" "$JAR"
fi
ln -sfn "$(basename "$JAR")" "$PREFIX/tla2tools.jar"
export TLA2TOOLS_JAR="$PREFIX/tla2tools.jar"

# ---------------------------------------------------------------------------
# 3. 环境变量
# ---------------------------------------------------------------------------
mkdir -p "$ENV_DIR"
{
  echo "# 由 tools/setup_tla.sh 生成（$(date +%F)）；形式化验证线 TLA+ 轨环境"
  echo "export TLA2TOOLS_JAR=\"$PREFIX/tla2tools.jar\""
  if [ "$USE_TARBALL_JRE" -eq 1 ]; then
    jh="$(dirname "$(dirname "$JAVA_BIN")")"
    echo "export JAVA_HOME=\"$jh\""
    echo 'case ":$PATH:" in *":$JAVA_HOME/bin:"*) ;; *) export PATH="$JAVA_HOME/bin:$PATH" ;; esac'
  fi
} > "$ENV_FILE"
log "已写 $ENV_FILE"
if [ "$NO_PROFILE" -eq 0 ]; then
  MARK="# jenny-formal-env (tools/setup_tla.sh)"
  for rc in "$HOME/.profile" "$HOME/.bashrc"; do
    [ -f "$rc" ] || [ "$rc" = "$HOME/.profile" ] || continue
    if ! grep -qF "$MARK" "$rc" 2>/dev/null; then
      printf '\n%s\n[ -f "%s" ] && . "%s"\n' "$MARK" "$ENV_FILE" "$ENV_FILE" >> "$rc"
      log "已在 $rc 末尾加入 source 行"
    fi
  done
fi

# ---------------------------------------------------------------------------
# 4. 自检：正常模型 0 违例 + 撤回守卫变异必报违例
# ---------------------------------------------------------------------------
if [ "$SKIP_SELFTEST" -eq 1 ]; then
  log "按 --skip-selftest 跳过自检"
else
  [ -n "$JAVA_BIN" ] || die "自检需要 Java（或加 --skip-selftest）"
  T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
  write_spec() {  # $1 = 模块名，$2 = Inc 的守卫
    cat > "$T/$1.tla" <<EOF
---- MODULE $1 ----
EXTENDS Naturals
VARIABLE rc
Init == rc = 0
Inc == $2 /\ rc' = rc + 1
Dec == rc > 0 /\ rc' = rc - 1
Next == Inc \/ Dec
Spec == Init /\ [][Next]_rc
Bounded == rc <= 3
====
EOF
    printf 'SPECIFICATION Spec\nINVARIANT Bounded\nCHECK_DEADLOCK FALSE\n' > "$T/$1.cfg"
  }
  write_spec SelfTestOk  'rc < 3'
  write_spec SelfTestMut 'rc < 4'   # 撤回守卫：rc 可到 4，必须违反 Bounded
  run_tlc() { (cd "$T" && "$JAVA_BIN" -Xmx"$XMX" -XX:+UseParallelGC -cp "$TLA2TOOLS_JAR" tlc2.TLC \
                -workers 1 -metadir "$T/meta_$1" -config "$1.cfg" "$1.tla" 2>&1); }
  set +e
  ok_out="$(run_tlc SelfTestOk)"; ok_rc=$?
  mut_out="$(run_tlc SelfTestMut)"; mut_rc=$?
  set -e
  if [ "$ok_rc" -ne 0 ] || ! printf '%s' "$ok_out" | grep -q "No error has been found"; then
    printf '%s\n' "$ok_out" | tail -20 >&2; die "自检失败：正常模型应 0 违例（退出码 $ok_rc）"
  fi
  if [ "$mut_rc" -eq 0 ] || ! printf '%s' "$mut_out" | grep -q "Invariant Bounded is violated"; then
    printf '%s\n' "$mut_out" | tail -20 >&2; die "自检失败：撤回守卫的变异模型应报 Bounded 违例（退出码 $mut_rc）"
  fi
  ver="$(printf '%s\n' "$ok_out" | sed -n 's/.*\(TLC2 Version [^)]*)\).*/\1/p' | head -1)"
  log "自检通过：${ver:-TLC}；正常模型 0 违例，变异模型报 Bounded 违例（TLC 退出码 $mut_rc）"
fi

log "完成。新开终端生效，或执行：. \"$ENV_FILE\""
log "  TLA2TOOLS_JAR=$PREFIX/tla2tools.jar"
