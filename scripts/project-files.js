import { readdirSync } from 'node:fs'
import { join, posix } from 'node:path'

// The audit and source-archive checks walk the same project boundary.
// Report symbolic links on request, without descending into their targets.
export function* projectFiles(root, links = false, dir = '') {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const file = posix.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (file !== 'dist' && !['.git', 'node_modules', 'scratch'].includes(entry.name)) yield* projectFiles(root, links, file)
    } else if (entry.isFile() || (links && entry.isSymbolicLink())) yield file
  }
}
