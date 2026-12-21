/** Detect Captain + TFC tables (migration not applied until backup PASS). */
export function isSchemaMissingError(error) {
  if (!error) return false;
  const msg = String(error.message || error).toLowerCase();
  const code = error.code;
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

export async function captainSchemaReady(sb) {
  if (!sb) return false;
  const { error } = await sb.from('captain_journeys').select('id').limit(1);
  if (!error) return true;
  return !isSchemaMissingError(error);
}