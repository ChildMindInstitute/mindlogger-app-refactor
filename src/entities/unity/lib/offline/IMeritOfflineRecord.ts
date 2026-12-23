import { DownloadedMeritAsset } from './downloadMeritTask';

// Where a download came from: the applet it belongs to, the exact config and
// the applet version it was made from.
export type MeritOfflineSource = {
  appletId: string;
  // Fingerprint of the config text (see getMeritConfigHash). The version alone
  // isn't enough: a resumed activity keeps running the config from when it
  // was started, which can be older than the current applet version.
  configHash: string;
  appletVersion: string;
};

// What we've downloaded for one MERIT item. See unity/README.md, "Offline
// MERIT tasks" -> "Download record" for an example.
export type MeritOfflineEntry = MeritOfflineSource & {
  // Each file saved so far, added one at a time as downloads finish.
  assets: DownloadedMeritAsset[];
  // True only once every file has downloaded.
  complete: boolean;
};

// What the download record can do. MeritOfflineRecord is the real one, saved in MMKV.
export type IMeritOfflineRecord = {
  get: (itemId: string) => MeritOfflineEntry | null;
  start: (itemId: string, source: MeritOfflineSource) => void;
  addAsset: (itemId: string, asset: DownloadedMeritAsset) => void;
  markComplete: (itemId: string) => void;
  remove: (itemId: string) => void;
  getItemIds: () => string[];
  clear: () => void;
};
