/* Optional Supabase REST sync client for Bolo v1.1.
 * Disabled by default - makes zero network calls unless the user configures
 * their own Supabase Project URL and anon key in Settings.
 *
 * Expected table schema (run once in Supabase SQL Editor):
 *   create table if not exists bolo_entries (
 *     id text primary key,
 *     payload jsonb not null,
 *     updated_at timestamptz not null default now()
 *   );
 * Deletions sync as rows whose payload is { tombstone: true, deletedAt }, so a
 * note deleted on one device is not resurrected by a pull on another.
 */

import { listEntries, listTombstones, saveEntry, deleteEntry } from './db.js';

function getConfig(settings) {
  const url = (settings.supabaseUrl || '').trim().replace(/\/+$/, '');
  const key = (settings.supabaseKey || '').trim();
  const table = (settings.supabaseTable || 'bolo_entries').trim();
  if (!url || !key) {
    throw new Error('Enter your Supabase Project URL and anon key in Settings first.');
  }
  return { url, key, table };
}

function makeHeaders(key) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal'
  };
}

export async function pushEntriesToSupabase(settings) {
  const { url, key, table } = getConfig(settings);
  const [entries, tombstones] = await Promise.all([listEntries(), listTombstones()]);
  const rows = entries.map((e) => ({
    id: e.id,
    payload: e,
    updated_at: e.updatedAt || e.createdAt || new Date().toISOString()
  }));
  rows.push(...tombstones.map((t) => ({
    id: t.id,
    payload: { tombstone: true, deletedAt: t.deletedAt },
    updated_at: t.deletedAt || new Date().toISOString()
  })));
  if (!rows.length) return 0;

  const res = await fetch(`${url}/rest/v1/${table}?on_conflict=id`, {
    method: 'POST',
    headers: makeHeaders(key),
    body: JSON.stringify(rows)
  });

  if (!res.ok) {
    throw new Error(`Sync push failed (${res.status}). Check table name and RLS policy.`);
  }
  return rows.length;
}

export async function pullEntriesFromSupabase(settings) {
  const { url, key, table } = getConfig(settings);
  const res = await fetch(`${url}/rest/v1/${table}?select=id,payload,updated_at`, {
    method: 'GET',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  });

  if (!res.ok) {
    throw new Error(`Sync pull failed (${res.status}). Check URL, key, and RLS policy.`);
  }

  const rows = await res.json();
  const [local, tombstones] = await Promise.all([listEntries(), listTombstones()]);
  const localMap = new Map(local.map((e) => [e.id, e]));
  const tombMap = new Map(tombstones.map((t) => [t.id, new Date(t.deletedAt || 0).getTime()]));
  let merged = 0;

  for (const row of rows || []) {
    const remote = row.payload;
    if (!remote?.id) continue;

    // a tombstone row from another device: honour the deletion locally too
    if (remote.tombstone) {
      const deletedAt = new Date(remote.deletedAt || row.updated_at || 0).getTime();
      if (localMap.has(remote.id) && deletedAt >= (tombMap.get(remote.id) || 0)) {
        await deleteEntry(remote.id);
      }
      continue;
    }

    const remoteTime = new Date(remote.updatedAt || row.updated_at || remote.createdAt || 0).getTime();
    const existing = localMap.get(remote.id);
    const localTime = existing
      ? new Date(existing.updatedAt || existing.createdAt || 0).getTime()
      : -1;
    // deleted here and not edited since: do not resurrect
    if (tombMap.has(remote.id) && (tombMap.get(remote.id) || 0) >= remoteTime) continue;
    if (!existing || remoteTime > localTime) {
      await saveEntry(remote);
      merged++;
    }
  }
  return merged;
}
