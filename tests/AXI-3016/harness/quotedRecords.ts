import { Client } from 'pg';
import { expect } from '@playwright/test';

/**
 * What Axiome recorded as quoted in a Word document, read in its database: no answer of the server
 * tells of a value that was given out but never confirmed, so only the rows show that a refused
 * request wrote nothing. Read only, and only for a throwaway stack.
 */
const DATABASE_URL = process.env.ORGANIZATION_DATABASE_URL?.trim() ?? '';

export const HAS_DATABASE = Boolean(DATABASE_URL);
export const DATABASE_SKIP_REASON =
  'cannot see what was recorded — set ORGANIZATION_DATABASE_URL to the organization-service database of a throwaway stack';

export interface QuotedRecord {
  id: string;
  version: number;
  text: string;
  isInserted: boolean;
}

/** Every version of every value quoted through one of the links, oldest first. */
export async function quotedRecords(linkIds: string[]): Promise<QuotedRecord[]> {
  const url = new URL(DATABASE_URL);
  const schema = url.searchParams.get('schema') ?? 'public';
  expect(schema).toMatch(/^\w+$/);
  url.search = '';
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    const { rows } = await client.query<QuotedRecord>(
      `SELECT i.id, v.version, v.text, v.inserted_at IS NOT NULL AS "isInserted"
         FROM "${schema}".report_quoted_items i LEFT JOIN "${schema}".report_quoted_item_versions v ON v.item_id = i.id
        WHERE i.link_id::text = ANY($1) ORDER BY i.created_at, i.id, v.version`,
      [linkIds],
    );
    return rows;
  } finally {
    await client.end();
  }
}
