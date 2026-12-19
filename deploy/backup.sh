#!/usr/bin/env bash
set -euo pipefail

# LiangLab Dashboard SQLite 在线备份脚本。
# 使用 Node 24 内置的 node:sqlite 执行 VACUUM INTO，生成一致性快照且不依赖 sqlite3 命令。
# 不读取或打印任何环境变量；成功时仅向 stdout 输出备份文件的绝对路径，日志写入 stderr。
#
# 可选环境变量：
#   DASHBOARD_DB  源数据库路径（默认 <repo>/server/data/dashboard.db，相对路径按仓库根解析）
#   BACKUP_DIR    备份输出目录（默认 <数据库所在目录>/backups，相对路径按仓库根解析）
#   BACKUP_KEEP   保留最近多少份同前缀备份（正整数，默认 14）

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

DB_PATH="${DASHBOARD_DB:-}"
if [ -z "$DB_PATH" ]; then
  DB_PATH="${ROOT_DIR}/server/data/dashboard.db"
else
  case "$DB_PATH" in
    /*) ;;
    *) DB_PATH="${ROOT_DIR}/${DB_PATH}" ;;
  esac
fi

OUT_DIR="${BACKUP_DIR:-$(dirname "$DB_PATH")/backups}"
case "$OUT_DIR" in
  /*) ;;
  *) OUT_DIR="${ROOT_DIR}/${OUT_DIR}" ;;
esac

KEEP="${BACKUP_KEEP:-14}"
if ! [[ "$KEEP" =~ ^[1-9][0-9]*$ ]]; then
  echo "BACKUP_KEEP 必须是正整数" >&2
  exit 1
fi

if [ ! -f "$DB_PATH" ]; then
  echo "数据库文件不存在：${DB_PATH}" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "未找到 node，无法执行备份" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

BASE_NAME="$(basename "$DB_PATH")"
PREFIX="${BASE_NAME%.*}"
if [ -z "$PREFIX" ]; then
  PREFIX="dashboard"
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="${OUT_DIR}/${PREFIX}-${STAMP}.db"
if [ -e "$DEST" ]; then
  suffix=1
  while [ -e "${OUT_DIR}/${PREFIX}-${STAMP}-${suffix}.db" ]; do
    suffix=$((suffix + 1))
  done
  DEST="${OUT_DIR}/${PREFIX}-${STAMP}-${suffix}.db"
fi

if ! node --input-type=module - "$DB_PATH" "$DEST" <<'NODE'
import { DatabaseSync } from 'node:sqlite';

const [src, dest] = process.argv.slice(2);
if (!src || !dest) {
  console.error('备份失败：缺少数据库或目标路径');
  process.exit(1);
}

try {
  const db = new DatabaseSync(src, { readOnly: true });
  try {
    const escaped = dest.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
  } finally {
    db.close();
  }
} catch (err) {
  console.error(`备份失败：${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
NODE
then
  rm -f -- "$DEST"
  exit 1
fi

if [ ! -s "$DEST" ]; then
  echo "备份失败：生成的文件为空" >&2
  rm -f -- "$DEST"
  exit 1
fi

# 只清理当前数据库同前缀的旧备份，保留最近 KEEP 份；按修改时间倒序，路径以 NUL 分隔避免空格问题。
count=0
while IFS= read -r -d '' entry; do
  count=$((count + 1))
  if [ "$count" -gt "$KEEP" ]; then
    old_path="${entry#* }"
    if [ -f "$old_path" ]; then
      rm -f -- "$old_path"
    fi
  fi
done < <(find "$OUT_DIR" -maxdepth 1 -type f -name "${PREFIX}-*.db" -printf '%T@ %p\0' | sort -z -nr)

echo "备份完成：${DEST}" >&2
printf '%s\n' "$DEST"
