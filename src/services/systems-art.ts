import type { System } from '../types.ts'
export interface ArtRecord { name: string; repository: string }
const names: Partial<Record<System, string>> = {
  NES:'Nintendo - Nintendo Entertainment System', SNES:'Nintendo - Super Nintendo Entertainment System',
  N64:'Nintendo - Nintendo 64', GameCube:'Nintendo - GameCube', Wii:'Nintendo - Wii', GBA:'Nintendo - Game Boy Advance',
  DS:'Nintendo - Nintendo DS', '3DS':'Nintendo - Nintendo 3DS',
}
export const SYSTEM_ART: Partial<Record<System, ArtRecord>> = Object.fromEntries(
  Object.entries(names).map(([system, name]) => [system, {name, repository:name.replaceAll(' ', '_')}]),
)
