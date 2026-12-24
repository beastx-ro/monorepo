import { expect, test } from 'vitest';
import { isInLiquidation } from '../index.ts';

test.each(['in Liquidation', 'EN LIQUIDATION', 'in liquidazione'])(
  'identifies %s in a legal name',
  (suffix) => {
    expect(isInLiquidation(`Quarzwerk AG ${suffix}`)).toBe(true);
  },
);

test('ordinary legal names with the word liquidation stay active', () => {
  expect(isInLiquidation('Liquidation Services AG')).toBe(false);
});
