import { parseManifest } from './manifest.ts';

const block = (value: unknown) =>
  `Report\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`;

describe('parseManifest', () => {
  it('reads the last block with an acceptance list', () => {
    const wanted = { acceptance: ['a.spec.ts'], setup: [], stubs: ['a.ts'] };
    const report = `${block({ ...wanted, acceptance: ['old'] })}${block(wanted)}${block({ other: 1 })}`;
    expect(parseManifest(report)).toEqual(wanted);
  });

  it.each([
    ['no block', 'Acceptance tests: a.spec.ts'],
    ['a missing list', block({ acceptance: ['a'], setup: [] })],
    ['a path outside', block({ acceptance: ['../a'], setup: [], stubs: [] })],
    ['a frozen stub', block({ acceptance: ['a'], setup: [], stubs: ['./a'] })],
  ])('rejects %s', (_, report) => {
    expect(() => parseManifest(report)).toThrow();
  });
});
