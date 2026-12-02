/**
 * 轻量级 C / C# 词法语法高亮器（零外部依赖，输出安全转义 HTML）
 */

const C_KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'do',
  'switch',
  'case',
  'default',
  'break',
  'continue',
  'return',
  'goto',
  'static',
  'const',
  'volatile',
  'extern',
  'struct',
  'enum',
  'typedef',
  'union',
  'sizeof',
  'interrupt',
  'code',
  'xdata',
  'data',
  'public',
  'private',
  'protected',
  'internal',
  'class',
  'namespace',
  'using',
  'new',
  'try',
  'catch',
  'finally',
  'throw',
  'override',
  'virtual',
  'partial',
  'this',
  'base',
  'true',
  'false',
  'null',
  'TRUE',
  'FALSE',
  'NULL',
])

const C_TYPES = new Set([
  'void',
  'int',
  'char',
  'short',
  'long',
  'float',
  'double',
  'unsigned',
  'signed',
  'bool',
  'BOOL',
  'bit',
  'u8',
  'u16',
  'u32',
  's8',
  's16',
  's32',
  'uint8_t',
  'uint16_t',
  'uint32_t',
  'int8_t',
  'int16_t',
  'int32_t',
  'string',
  'byte',
  'object',
  'var',
  'DateTime',
  'TimeSpan',
])

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 将完整源码按行转为带语法着色 <span> 的 HTML 数组（正确追踪跨行 /* ... *\/ 注释）
 */
export function highlightSourceLines(content: string): string[] {
  const lines = content.split('\n')
  const out: string[] = []
  let inBlockComment = false

  for (const line of lines) {
    let i = 0
    let html = ''
    const len = line.length

    while (i < len) {
      if (inBlockComment) {
        const end = line.indexOf('*/', i)
        if (end === -1) {
          html += `<span class="tok-cm">${escapeHtml(line.slice(i))}</span>`
          i = len
        } else {
          html += `<span class="tok-cm">${escapeHtml(line.slice(i, end + 2))}</span>`
          inBlockComment = false
          i = end + 2
        }
        continue
      }

      const ch = line[i]
      const next = line[i + 1]

      // 块注释开始
      if (ch === '/' && next === '*') {
        inBlockComment = true
        const end = line.indexOf('*/', i + 2)
        if (end === -1) {
          html += `<span class="tok-cm">${escapeHtml(line.slice(i))}</span>`
          i = len
        } else {
          html += `<span class="tok-cm">${escapeHtml(line.slice(i, end + 2))}</span>`
          inBlockComment = false
          i = end + 2
        }
        continue
      }

      // 行注释
      if (ch === '/' && next === '/') {
        html += `<span class="tok-cm">${escapeHtml(line.slice(i))}</span>`
        break
      }

      // 预处理指令 (#include / #define / #ifdef ...)
      if (ch === '#' && line.slice(0, i).trim() === '') {
        const m = line.slice(i).match(/^#\s*[A-Za-z_][A-Za-z0-9_]*/)
        if (m) {
          html += `<span class="tok-pp">${escapeHtml(m[0])}</span>`
          i += m[0].length
          continue
        }
      }

      // 字符串 / 字符常量
      if (ch === '"' || ch === "'") {
        let j = i + 1
        while (j < len) {
          if (line[j] === '\\') {
            j += 2
            continue
          }
          if (line[j] === ch) {
            j++
            break
          }
          j++
        }
        html += `<span class="tok-str">${escapeHtml(line.slice(i, j))}</span>`
        i = j
        continue
      }

      // 十六进制或十进制数字
      if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
        const m = line.slice(i).match(/^(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?)[uUlLfF]*/)
        if (m) {
          html += `<span class="tok-num">${escapeHtml(m[0])}</span>`
          i += m[0].length
          continue
        }
      }

      // 标识符 / 关键字 / 类型 / 函数调用
      if (/[A-Za-z_]/.test(ch)) {
        const m = line.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)
        if (m) {
          const word = m[0]
          const after = line.slice(i + word.length).trimStart()
          if (C_KEYWORDS.has(word)) {
            html += `<span class="tok-kw">${escapeHtml(word)}</span>`
          } else if (C_TYPES.has(word)) {
            html += `<span class="tok-ty">${escapeHtml(word)}</span>`
          } else if (after.startsWith('(')) {
            html += `<span class="tok-fn">${escapeHtml(word)}</span>`
          } else if (/^[A-Z][A-Z0-9_]{2,}$/.test(word)) {
            html += `<span class="tok-mac">${escapeHtml(word)}</span>`
          } else {
            html += escapeHtml(word)
          }
          i += word.length
          continue
        }
      }

      html += escapeHtml(ch)
      i++
    }

    out.push(html || ' ')
  }

  return out
}
