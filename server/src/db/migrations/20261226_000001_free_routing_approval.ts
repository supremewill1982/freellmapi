// Explicit opt-in for models whose endpoint has been independently confirmed free.
// Unknown or paid-equivalent pricing is not evidence of a free endpoint.
import type { Db } from '../types.js';

function hasColumn(db: Db, table: string, column: string): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return columns.some(candidate => candidate.name === column);
}

export function up(db: Db): void {
  if (!hasColumn(db, 'models', 'free_routing_approved')) {
    db.prepare('ALTER TABLE models ADD COLUMN free_routing_approved INTEGER NOT NULL DEFAULT 0').run();
  }
}

export function down(db: Db): void {
  if (hasColumn(db, 'models', 'free_routing_approved')) {
    db.prepare('ALTER TABLE models DROP COLUMN free_routing_approved').run();
  }
}
