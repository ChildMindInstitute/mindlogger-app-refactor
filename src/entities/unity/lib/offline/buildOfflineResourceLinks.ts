/**
 * Builds the file we send Unity so it loads a task's images and audio from the
 * device instead of the web. One link per file; a resource with both an image
 * and audio gets two links. For example:
 *
 *   {
 *     "m_listOfflineResourceLinks": [
 *       {
 *         "m_resourceSetType": 4,
 *         "m_sResourceSetName": "Maske",
 *         "m_sResourcePath": "/var/mobile/.../Documents/merit/<item id>/1815549487.png",
 *         "m_sResourceName": "0 New Mask"
 *       },
 *       {
 *         "m_resourceSetType": 4,
 *         "m_sResourceSetName": "Maske",
 *         "m_sResourcePath": "/var/mobile/.../Documents/merit/<item id>/1584005407.mp3",
 *         "m_sResourceName": "0 New Mask"
 *       }
 *     ]
 *   }
 */
import { MeritOfflineEntry } from './IMeritOfflineRecord';
import { toAbsolutePath } from './meritPaths';

export type OfflineResourceLink = {
  m_resourceSetType: number;
  m_sResourceSetName: string;
  // Full path to the file on this device.
  m_sResourcePath: string;
  m_sResourceName: string;
};

export type OfflineResourceLinks = {
  m_listOfflineResourceLinks: OfflineResourceLink[];
};

/**
 * Turns a saved entry into the links Unity expects. Paths are made full here,
 * at launch, because the documents folder's full path can change between app
 * updates.
 */
export const buildOfflineResourceLinks = (
  entry: MeritOfflineEntry,
): OfflineResourceLinks => ({
  m_listOfflineResourceLinks: entry.assets.map(asset => ({
    m_resourceSetType: asset.resourceSetType,
    m_sResourceSetName: asset.resourceSetName,
    m_sResourcePath: toAbsolutePath(asset.relativePath),
    m_sResourceName: asset.resourceName,
  })),
});
