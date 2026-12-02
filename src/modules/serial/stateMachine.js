export const statuses = ['PRODUCED', 'IN_WAREHOUSE', 'DISTRIBUTED', 'SOLD', 'CONSUMER_VERIFIED'];

export function canTransition(from, to, { ownChannel = false } = {}) {
  if (ownChannel && from === 'IN_WAREHOUSE' && to === 'SOLD') return true;
  const index = statuses.indexOf(from);
  return index >= 0 && index < statuses.length - 1 && statuses[index + 1] === to;
}
