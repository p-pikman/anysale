import { readFile, writeFile } from 'node:fs/promises'

// The bundler collects imported JavaScript licenses. Add the CSS, font,
// and project notices that can fall outside the generated module graph.
const files = [
  'LICENSE',
  'NOTICE',
  'node_modules/@fontsource-variable/manrope/LICENSE',
  'node_modules/@lucide/svelte/LICENSE',
  'node_modules/daisyui/LICENSE',
  'node_modules/tailwindcss/LICENSE',
  'node_modules/echarts/NOTICE',
  'node_modules/tslib/CopyrightNotice.txt',
]
const bundled = await readFile('dist/dependencies.txt', 'utf8')
const texts = await Promise.all(
  files.map(
    async (file) => file.replace(/^node_modules\//, '') + '\n\n' + (await readFile(file, 'utf8')).trim(),
  ),
)
await writeFile('dist/dependencies.txt', [...texts, bundled].join('\n\n---\n\n'))
