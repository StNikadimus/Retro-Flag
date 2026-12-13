import { describe, expect, it } from 'vitest';
import { fallbackTeam, kitLookup, pickKits, recolorPixels, teamByName, type LibTeam, type TeamLibrary } from '../src/game/looks/teamLibrary';

const keyColors = { jersey: { base: '#c8423a', shade: '#96312b' }, pants: { base: '#e9e2cc', shade: '#bab39e' } };

const team = (name: string, kits: [string, LibTeam['kits'][number]['kind'], string][]): LibTeam => ({
  id: name,
  name,
  shortName: null,
  abbr: name.slice(0, 3).toUpperCase(),
  colors: { primary: kits[0][2], secondary: '#ffffff' },
  logo: null,
  stadium: null,
  kits: kits.map(([id, kind, jersey]) => ({ id, name: id, kind, colors: { jersey, pants: '#1a1a1a' } })),
  activeKit: kits[0][0],
});

describe('team library kits', () => {
  it('recolours key colours and their shades into the kit', () => {
    const px = new Uint8ClampedArray([0xc8, 0x42, 0x3a, 255, 0x96, 0x31, 0x2b, 255, 1, 2, 3, 255]);
    recolorPixels(px, kitLookup(keyColors, { jersey: '#ffd23f' }));
    expect([...px.slice(0, 3)]).toEqual([0xff, 0xd2, 0x3f]);
    // The shade keeps the artist's light/shade ratio, so it is a darker yellow.
    expect(px[4]).toBeLessThan(0xff);
    expect(px[4]).toBeGreaterThan(px[6]);
    // Other colours (skin, hair...) are left alone.
    expect([...px.slice(8, 11)]).toEqual([1, 2, 3]);
  });

  it('gives the opponent a kit that stands out from yours', () => {
    const you = team('Tigers', [['th', 'home', '#1a1a1a']]);
    const them = team('Miners', [
      ['mh', 'home', '#1a1a1a'],
      ['ma', 'away', '#202020'],
      ['mx', 'alternate', '#f4f4f0'],
    ]);
    const k = pickKits(you, them);
    expect(k.home.id).toBe('th');
    expect(k.away.id).toBe('mx');
  });

  it('keeps the kit you picked', () => {
    const you = team('Tigers', [
      ['th', 'home', '#f47b20'],
      ['ta', 'away', '#1a1a1a'],
    ]);
    const them = team('Miners', [['mh', 'home', '#ffd23f']]);
    expect(pickKits(you, them, 'ta').home.id).toBe('ta');
  });

  it('builds stand-in kits for teams the library does not know', () => {
    const lib: TeamLibrary = { format: 'retro-flag-team-library', version: 1, keyColors, teams: [], looks: {} };
    const t = teamByName(lib, 'Celje Storm', 'CEL');
    expect(t.kits.length).toBe(2);
    expect(t.kits[0].colors.jersey).not.toBe(t.kits[1].colors.jersey);
    expect(fallbackTeam('Celje Storm', 'CEL').kits[0].colors.jersey).toBe(t.kits[0].colors.jersey);
    expect(teamByName(null, 'My Team', 'MY', '#c8102e').kits[0].colors.jersey).toBe('#c8102e');
  });
});
