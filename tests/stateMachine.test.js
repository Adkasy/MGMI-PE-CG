import { expect, test } from 'vitest';
import { canTransition, statuses } from '../src/modules/serial/stateMachine.js';

for (const ownChannel of [false, true]) {
  for (const [i, from] of statuses.entries()) {
    for (const [j, to] of statuses.entries()) {
      test(`${from} -> ${to}, ownChannel=${ownChannel}`, () => {
        const valid = j === i + 1 || (ownChannel && from === 'IN_WAREHOUSE' && to === 'SOLD');
        expect(canTransition(from, to, { ownChannel })).toBe(valid);
      });
    }
  }
}
test('unknown states and terminal state cannot transition', () => {
  expect(canTransition('UNKNOWN', 'PRODUCED')).toBe(false);
  expect(canTransition('CONSUMER_VERIFIED', undefined)).toBe(false);
});
