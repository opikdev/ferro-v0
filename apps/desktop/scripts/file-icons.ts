/**
 * Regenerates the Files card's icons from material-icon-theme:
 *
 *   npm pack material-icon-theme && tar xzf material-icon-theme-*.tgz
 *   node apps/desktop/scripts/file-icons.ts package
 *
 * Writes one sprite of the icons below, toned down, and the theme's name tables for those icons
 * alone, so the app ships a few hundred kilobytes rather than the theme's 1,200 icons.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const OUT = resolve(import.meta.dirname, '../src/renderer/src/features/files/icons')

/**
 * The theme's palette is built for a tree where the icon is a row's only colour; ours share rows
 * with change letters and a lime accent. Hue still says what the file is.
 */
const CHROMA = 0.65

const FILE_ICONS = [
  'file',
  'rust',
  'toml',
  'typescript',
  'typescript-def',
  'react_ts',
  'javascript',
  'react',
  'test-ts',
  'test-js',
  'test-jsx',
  'json',
  'markdown',
  'mdx',
  'readme',
  'changelog',
  'contributing',
  'license',
  'python',
  'go',
  'go-mod',
  'java',
  'kotlin',
  'swift',
  'c',
  'cpp',
  'h',
  'hpp',
  'csharp',
  'ruby',
  'php',
  'html',
  'css',
  'sass',
  'less',
  'yaml',
  'xml',
  'svg',
  'image',
  'lock',
  'git',
  'docker',
  'console',
  'powershell',
  'database',
  'tune',
  'settings',
  'nix',
  'lua',
  'zig',
  'vue',
  'svelte',
  'astro',
  'graphql',
  'prisma',
  'makefile',
  'just',
  'cmake',
  'nodejs',
  'npm',
  'pnpm',
  'yarn',
  'bun',
  'tsconfig',
  'vite',
  'vitest',
  'jest',
  'playwright',
  'tailwindcss',
  'eslint',
  'prettier',
  'biome',
  'editorconfig',
  'github-actions-workflow',
  'document',
  'pdf',
  'font',
  'zip',
  'video',
  'audio',
  'log',
  'table',
  'diff',
  'certificate',
  'key',
  'jupyter',
  'terraform',
  'proto',
  'webassembly',
  'dart',
  'elixir',
  'erlang',
  'haskell',
  'ocaml',
  'scala',
  'julia',
  'r',
  'vim',
  'claude',
]

/** Folders common enough to earn their own icon; the rest get the plain one. */
const FOLDERS = [
  '.cargo',
  '.github',
  '.husky',
  '.vscode',
  '__mocks__',
  '__tests__',
  'android',
  'api',
  'app',
  'apps',
  'assets',
  'bin',
  'build',
  'client',
  'components',
  'config',
  'controllers',
  'core',
  'crates',
  'css',
  'database',
  'db',
  'dist',
  'doc',
  'docs',
  'e2e',
  'examples',
  'features',
  'fixtures',
  'fonts',
  'helpers',
  'hooks',
  'i18n',
  'icons',
  'images',
  'img',
  'include',
  'ios',
  'layouts',
  'lib',
  'locales',
  'middleware',
  'migrations',
  'mocks',
  'models',
  'node_modules',
  'out',
  'packages',
  'pages',
  'plugins',
  'public',
  'resources',
  'routes',
  'script',
  'scripts',
  'server',
  'services',
  'shared',
  'spec',
  'src',
  'static',
  'store',
  'styles',
  'target',
  'templates',
  'test',
  'tests',
  'tools',
  'types',
  'ui',
  'utils',
  'vendor',
  'views',
]

/** VS Code knows these by language rather than extension, so the theme's table leaves them out. */
const LANGUAGE_EXTENSIONS: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  cjs: 'javascript',
  mjs: 'javascript',
  html: 'html',
  yaml: 'yaml',
  yml: 'yaml',
  php: 'php',
  diff: 'diff',
  patch: 'diff',
}
const EXTRA_NAMES: Record<string, string> = { 'claude.md': 'claude', 'agents.md': 'claude' }

interface Manifest {
  iconDefinitions: Record<string, { iconPath: string }>
  fileNames: Record<string, string>
  fileExtensions: Record<string, string>
  folderNames: Record<string, string>
  folderNamesExpanded: Record<string, string>
}

const HEX = /#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/gi

function main(packageDir: string): void {
  const manifest: Manifest = JSON.parse(
    readFileSync(join(packageDir, 'dist/material-icons.json'), 'utf8'),
  )
  const files = new Set(FILE_ICONS)
  // Looked up by the lowercased name, as macOS treats README.md and readme.md as one file.
  const names = Object.fromEntries(
    Object.entries({ ...pick(manifest.fileNames, files), ...EXTRA_NAMES }).map(([name, icon]) => [
      name.toLowerCase(),
      icon,
    ]),
  )
  const extensions = { ...LANGUAGE_EXTENSIONS, ...pick(manifest.fileExtensions, files) }
  const folders: Record<string, [string, string]> = {}
  for (const name of FOLDERS) {
    const closed = manifest.folderNames[name]
    const open = manifest.folderNamesExpanded[name]
    if (!closed || !open) throw new Error(`the theme has no icon for the folder ${name}`)
    folders[name] = [closed, open]
  }
  const icons = new Set([...FILE_ICONS, 'folder', 'folder-open', ...Object.values(folders).flat()])

  const symbols = [...icons].toSorted().map((icon) => {
    const definition = manifest.iconDefinitions[icon]
    if (!definition) throw new Error(`the theme has no icon ${icon}`)
    return symbol(icon, readFileSync(join(packageDir, 'dist', definition.iconPath), 'utf8'))
  })
  mkdirSync(OUT, { recursive: true })
  writeFileSync(
    join(OUT, 'sprite.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join('')}</svg>\n`,
  )
  writeFileSync(join(OUT, 'table.ts'), tableSource(names, extensions, folders))
  copyFileSync(join(packageDir, 'LICENSE'), join(OUT, 'LICENSE'))
  console.log(
    `${icons.size} icons, ${Object.keys(names).length} names, ` +
      `${Object.keys(extensions).length} extensions, ${FOLDERS.length} folders`,
  )
}

function pick(table: Record<string, string>, shipped: ReadonlySet<string>): Record<string, string> {
  return Object.fromEntries(Object.entries(table).filter(([, icon]) => shipped.has(icon)))
}

function symbol(icon: string, source: string): string {
  const viewBox = /viewBox="([^"]+)"/.exec(source)?.[1]
  if (!viewBox) throw new Error(`${icon} has no viewBox`)
  const body = source
    .slice(source.indexOf('>') + 1, source.lastIndexOf('</svg>'))
    // Every icon shares one document once in the sprite, so each keeps its ids to itself.
    .replaceAll(/\bid="([^"]*)"/g, `id="file-icon-${icon}-$1"`)
    .replaceAll(/url\(#([^)]*)\)/g, `url(#file-icon-${icon}-$1)`)
    .replaceAll(/href="#([^"]*)"/g, `href="#file-icon-${icon}-$1"`)
    .replaceAll(HEX, (_, digits: string) => tone(digits))
  return `<symbol id="file-icon-${icon}" viewBox="${viewBox}">${body}</symbol>`
}

function tableSource(
  names: Record<string, string>,
  extensions: Record<string, string>,
  folders: Record<string, [string, string]>,
): string {
  return `// Generated by scripts/file-icons.ts from material-icon-theme. Don't edit.

export const FILE_NAMES: Readonly<Record<string, string>> = {
${entries(names)}
}

export const EXTENSIONS: Readonly<Record<string, string>> = {
${entries(extensions)}
}

/** A folder's icon when closed, then open. */
export const FOLDERS: Readonly<Record<string, readonly [string, string]>> = {
${entries(folders)}
}
`
}

function entries(record: Record<string, unknown>): string {
  return Object.entries(record)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`)
    .join('\n')
}

/** The colour with its chroma scaled in OKLab, so it keeps its hue and lightness. */
function tone(digits: string): string {
  const full = digits.length === 3 ? digits.replaceAll(/./g, (digit) => digit + digit) : digits
  const alpha = full.slice(6)
  const [r, g, b] = [0, 2, 4].map((at) =>
    toLinear(Number.parseInt(full.slice(at, at + 2), 16) / 255),
  )
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s) * CHROMA
  const bb = (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s) * CHROMA
  const l3 = (lightness + 0.3963377774 * a + 0.2158037573 * bb) ** 3
  const m3 = (lightness - 0.1055613458 * a - 0.0638541728 * bb) ** 3
  const s3 = (lightness - 0.0894841775 * a - 1.291485548 * bb) ** 3
  const rgb = [
    4.0767416621 * l3 - 3.3077118276 * m3 + 0.2309699292 * s3,
    -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3,
    -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3,
  ]
  return `#${rgb
    .map((channel) =>
      Math.round(toSrgb(channel) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}${alpha}`
}

function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function toSrgb(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel))
  return clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055
}

const [packageDir] = process.argv.slice(2)
if (!packageDir) throw new Error('pass the unpacked material-icon-theme folder')
main(packageDir)
