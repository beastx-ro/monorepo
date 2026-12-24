import { expect, test } from 'vitest';
import { isPublicAddress } from '../index.ts';

test.each(['93.184.216.34', '8.8.8.8', '2606:4700:4700::1111'])(
  'accepts public unicast address %s',
  (address) => {
    expect(isPublicAddress(address)).toBe(true);
  },
);

test.each([
  '127.0.0.1',
  '10.0.0.1',
  '172.16.0.1',
  '192.168.0.1',
  '169.254.1.2',
  '100.64.0.1',
  '224.0.0.1',
  '240.0.0.1',
  '192.0.2.1',
  '0.0.0.0',
  '::1',
  '::',
  'fc00::1',
  'fe80::1',
  'ff02::1',
  '::ffff:192.168.1.2',
  'invalid',
])('rejects non-public or invalid address %s', (address) => {
  expect(isPublicAddress(address)).toBe(false);
});
