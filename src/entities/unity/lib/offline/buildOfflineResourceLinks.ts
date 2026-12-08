/**
 * Builds the file list we send Unity so it loads a task's images and audio
 * from the device instead of the web: one entry per resource, image and audio
 * side by side, as file:// URLs.
 *
 * See unity/README.md, "Offline MERIT tasks" -> "File list sent to Unity" for an example.
 */
import { MeritOfflineEntry } from './IMeritOfflineRecord';
import { toAbsolutePath } from './meritPaths';

export type OfflineResourceLink = {
  m_resourceSetType: number;
  m_sResourceSetName: string;
  // file:// URL of the resource's image on this device, or "" if it has none.
  // Replaces the config's m_sImageURL.
  m_sResourcePath: string;
  m_sResourceName: string;
  // file:// URL of the resource's audio on this device, or "" if it has none.
  // Replaces the config's m_sAudioURL.
  m_sAudioResourceLink: string;
};

// Unity loads these with UnityWebRequest, which reads a plain path like
// "/data/..." as a web address (https://localhost/data/...) and fails, so each
// path is sent as a file:// URL instead.
const toFileUrl = (relativePath: string) =>
  `file://${toAbsolutePath(relativePath)}`;

export type OfflineResourceLinks = {
  m_listOfflineResourceLinks: OfflineResourceLink[];
};

/**
 * Turns a saved entry into the links Unity expects. The saved entry has one
 * asset per file, so a resource's image and audio are combined into one link.
 * Resources are told apart by set type, set name and resource name. Unity
 * itself matches a link to a resource by resource name only, so two resources
 * with the same name in different sets may get each other's files (a Unity-side
 * limitation). Paths are made full here, at launch, because the
 * documents folder's full path can change between app updates.
 */
export const buildOfflineResourceLinks = (
  entry: MeritOfflineEntry,
): OfflineResourceLinks => {
  // Links by resource, in the order resources first appear.
  const linksByResource = new Map<string, OfflineResourceLink>();

  for (const asset of entry.assets) {
    const key = JSON.stringify([
      asset.resourceSetType,
      asset.resourceSetName,
      asset.resourceName,
    ]);

    let link = linksByResource.get(key);
    if (!link) {
      link = {
        m_resourceSetType: asset.resourceSetType,
        m_sResourceSetName: asset.resourceSetName,
        m_sResourcePath: '',
        m_sResourceName: asset.resourceName,
        m_sAudioResourceLink: '',
      };
      linksByResource.set(key, link);
    }

    // Fill the side this file belongs to. If a resource somehow has two
    // files of the same kind, the first one wins.
    const path = toFileUrl(asset.relativePath);
    if (asset.kind === 'image' && !link.m_sResourcePath) {
      link.m_sResourcePath = path;
    } else if (asset.kind === 'audio' && !link.m_sAudioResourceLink) {
      link.m_sAudioResourceLink = path;
    }
  }

  return { m_listOfflineResourceLinks: [...linksByResource.values()] };
};
