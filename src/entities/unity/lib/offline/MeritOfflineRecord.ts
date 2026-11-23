/**
 * Keeps track of what's been downloaded for each MERIT item, so we know
 * whether a task can run offline and whether its files are out of date.
 *
 * One entry per MERIT item, saved as JSON under the item's id. The files
 * themselves live on disk (see meritPaths.ts); this only stores where they
 * are and what they were downloaded from.
 *
 * A download goes:
 *   start(itemId, ...)     -> fresh entry, no files, not complete
 *   addAsset(itemId, ...)  -> called once per file as it finishes
 *   markComplete(itemId)   -> every file is in, the task can run offline
 */
import { MMKV } from 'react-native-mmkv';

import { getStringHashCode } from '@app/shared/lib/utils/common';

import { DownloadedMeritAsset } from './downloadMeritTask';
import {
  IMeritOfflineRecord,
  MeritOfflineEntry,
  MeritOfflineSource,
} from './IMeritOfflineRecord';

// A short fingerprint of a config's text, so we can tell when it changes
// without storing the whole config. Same text always gives the same hash.
export const getMeritConfigHash = (configText: string) =>
  String(getStringHashCode(configText));

// True if both describe the same file for the same resource (same set,
// resource name, kind and URL).
const isSameAsset = (a: DownloadedMeritAsset, b: DownloadedMeritAsset) =>
  a.resourceSetName === b.resourceSetName &&
  a.resourceName === b.resourceName &&
  a.kind === b.kind &&
  a.url === b.url;

export function MeritOfflineRecord(storage: MMKV): IMeritOfflineRecord {
  // Reads an item's entry, or null if it has none.
  function get(itemId: string): MeritOfflineEntry | null {
    const json = storage.getString(itemId);
    return json ? (JSON.parse(json) as MeritOfflineEntry) : null;
  }

  // Saves an item's entry, replacing what was there.
  function set(itemId: string, entry: MeritOfflineEntry) {
    storage.set(itemId, JSON.stringify(entry));
  }

  // Begins a new download: replaces any old entry with an empty one.
  function start(itemId: string, source: MeritOfflineSource) {
    set(itemId, {
      appletId: source.appletId,
      configHash: source.configHash,
      appletVersion: source.appletVersion,
      assets: [],
      complete: false,
    });
  }

  // Records one finished file. Ignored if the item has no entry (start wasn't
  // called) or the file is already recorded.
  function addAsset(itemId: string, asset: DownloadedMeritAsset) {
    const entry = get(itemId);
    if (!entry) {
      return;
    }

    if (entry.assets.some(saved => isSameAsset(saved, asset))) {
      return;
    }

    set(itemId, { ...entry, assets: [...entry.assets, asset] });
  }

  // Marks the download as finished. Ignored if the item has no entry.
  function markComplete(itemId: string) {
    const entry = get(itemId);
    if (!entry) {
      return;
    }

    set(itemId, { ...entry, complete: true });
  }

  // Forgets an item entirely (its files on disk are deleted separately).
  function remove(itemId: string) {
    storage.remove(itemId);
  }

  // Every item that has an entry, e.g. for cleaning up removed applets.
  function getItemIds() {
    return storage.getAllKeys();
  }

  // Forgets every item, e.g. on logout.
  function clear() {
    storage.clearAll();
  }

  return {
    get,
    start,
    addAsset,
    markComplete,
    remove,
    getItemIds,
    clear,
  };
}
