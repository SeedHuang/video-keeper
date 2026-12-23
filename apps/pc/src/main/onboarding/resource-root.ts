import { accessSync, constants, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, parse } from 'node:path'

/** 六条校验各自的拒绝原因；`code` 把六种原因收敛成三类 HTTP 语义 */
export type RootIssue =
  | 'empty'
  | 'not_absolute'
  | 'disk_root'
  | 'home_dir'
  | 'install_dir'
  | 'not_found'
  | 'not_dir'
  | 'not_writable'

export type RootCode = 'E_PATH_NOT_ALLOWED' | 'E_PATH_NOT_FOUND' | 'E_READONLY'

export type RootCheck =
  | { ok: true }
  | { ok: false; reason: RootIssue; code: RootCode; message: string }

const MESSAGES: Record<RootIssue, string> = {
  empty: '请填写资源目录',
  not_absolute: '请填写绝对路径',
  disk_root: '不能直接选磁盘根目录',
  home_dir: '不能直接选用户主目录',
  install_dir: '不能放在程序安装目录里',
  not_found: '这个目录不存在',
  not_dir: '这个路径不是目录',
  not_writable: '目录不可写，请换一个',
}

const CODES: Record<RootIssue, RootCode> = {
  empty: 'E_PATH_NOT_FOUND',
  not_absolute: 'E_PATH_NOT_ALLOWED',
  disk_root: 'E_PATH_NOT_ALLOWED',
  home_dir: 'E_PATH_NOT_ALLOWED',
  install_dir: 'E_PATH_NOT_ALLOWED',
  not_found: 'E_PATH_NOT_FOUND',
  not_dir: 'E_PATH_NOT_ALLOWED',
  not_writable: 'E_READONLY',
}

function deny(reason: RootIssue): RootCheck {
  return { ok: false, reason, code: CODES[reason], message: MESSAGES[reason] }
}

function writable(p: string): boolean {
  try {
    accessSync(p, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * 资源根目录六条校验（servcies/pc/config/index.md:74）：
 * 绝对路径、存在、可写、不在安装目录内、不是磁盘根、不是用户主目录本身。
 *
 * `canWrite` 只为单测可注入——生产走 `accessSync`。
 */
export function validateResourceRoot(p: string, canWrite: (dir: string) => boolean = writable): RootCheck {
  if (!p) return deny('empty')
  if (!isAbsolute(p)) return deny('not_absolute')
  if (p === parse(p).root) return deny('disk_root')

  const strip = (s: string) => s.replace(/[\\/]+$/, '').toLowerCase()
  if (strip(p) === strip(homedir())) return deny('home_dir')
  if (/[\\/]appdata[\\/]local[\\/]programs[\\/]keeper([\\/]|$)/i.test(p)) return deny('install_dir')

  try {
    if (!statSync(p).isDirectory()) return deny('not_dir')
  } catch {
    return deny('not_found')
  }
  if (!canWrite(p)) return deny('not_writable')
  return { ok: true }
}
