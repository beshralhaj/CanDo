// Prints the SQL of every migration (used to refresh DATABASE.md): npx tsx scripts/print-schema.ts
import { MIGRATIONS } from '../src/db/schema';

for (const m of MIGRATIONS) {
  console.log(`-- ═════ Migration ${m.version}: ${m.name}${m.optional ? ' (optional)' : ''} ═════`);
  console.log(m.sql.trim());
  if (m.seed) console.log(`\n-- seed ($now = Date.now())\n${m.seed.trim()}`);
  console.log('');
}
