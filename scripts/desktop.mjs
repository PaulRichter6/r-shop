import { build } from 'esbuild'
const watch = process.argv.includes('--watch')
const options = {
  entryPoints: ['desktop/main.ts', 'desktop/preload.ts'],
  outdir: 'dist-desktop',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  external: ['electron', '7zip-bin', '7zip-bin/*'],
  format: 'cjs',
}
if (watch) {
  const { context } = await import('esbuild')
  await (await context(options)).watch()
} else {
  await build(options)
}
