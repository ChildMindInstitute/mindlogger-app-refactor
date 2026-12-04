// ============================================================================
// Message from Unity to ReactNative
// ============================================================================

export const UnityEventUnityStarted = 'UnityStarted';
export const UnityEventEndUnity = 'EndUnity';
export const UnityEventActivityCompleted = 'ActivityCompleted';
export const UnityEventDataExport = 'DataExport';
export const UnityEventSetOrientation = 'SetOrientation';

export type UnityEvent =
  | typeof UnityEventUnityStarted
  | typeof UnityEventEndUnity
  | typeof UnityEventActivityCompleted
  | typeof UnityEventDataExport
  | typeof UnityEventSetOrientation;

type U2RNMessageBase<TUnityEvent extends UnityEvent> = {
  m_sId: string;
  m_sKey: TUnityEvent;
  m_sAdditionalInfo?: string;
  [key: string]: unknown;
};

export type U2RNMessageUnityStarted = U2RNMessageBase<
  typeof UnityEventUnityStarted
>;

export type U2RNMessageEndUnity = U2RNMessageBase<typeof UnityEventEndUnity>;

export type U2RNMessageActivityCompleted = U2RNMessageBase<
  typeof UnityEventActivityCompleted
>;

export type U2RNMessageDataExport = U2RNMessageBase<
  typeof UnityEventDataExport
> & {
  m_listDataPaths: Array<string>;
};

export type U2RNMessageSetOrientation = U2RNMessageBase<
  typeof UnityEventSetOrientation
> & {
  m_sAdditionalInfo: 'Portrait' | 'LandscapeLeft' | 'LandscapeRight';
};

export type U2RNMessage =
  | U2RNMessageUnityStarted
  | U2RNMessageEndUnity
  | U2RNMessageActivityCompleted
  | U2RNMessageDataExport
  | U2RNMessageSetOrientation;

// ============================================================================
// Message from ReactNative to Unity
// ============================================================================

export const UnityCommandEcho = 'Echo';
export const UnityCommandReset = 'Reset';
export const UnityCommandLoadConfigFile = 'LoadConfigFile';
export const UnityCommandLoadConfigFromJson = 'LoadConfigFromJson';
export const UnityCommandDataExportReceived = 'DataExportReceived';
// Tells Unity where each of a task's downloaded images/sounds is on the device.
// m_sAdditionalInfo holds the m_listOfflineResourceLinks JSON. Unity doesn't
// reply to it. The spelling ("Recieved") matches Unity's key.
export const UnityCommandOfflineURLDataReceived = 'OfflineURL_DataRecieved';

export type UnityCommand =
  | typeof UnityCommandEcho
  | typeof UnityCommandReset
  | typeof UnityCommandLoadConfigFile
  | typeof UnityCommandLoadConfigFromJson
  | typeof UnityCommandDataExportReceived
  | typeof UnityCommandOfflineURLDataReceived;

type RN2UMessageBase<TUnityCommand extends UnityCommand> = {
  m_sId: string;
  m_sKey: TUnityCommand;
  m_sAdditionalInfo?: string;
};

export type RN2UMessageEcho = RN2UMessageBase<typeof UnityCommandEcho>;

export type RN2UMessageReset = RN2UMessageBase<typeof UnityCommandReset>;

export type RN2UMessageLoadConfigFile = RN2UMessageBase<
  typeof UnityCommandLoadConfigFile
>;

export type RN2UMessageLoadConfigFromJson = RN2UMessageBase<
  typeof UnityCommandLoadConfigFromJson
>;

export type RN2UMessageDataExportReceived = RN2UMessageBase<
  typeof UnityCommandDataExportReceived
>;

export type RN2UMessageOfflineURLDataReceived = RN2UMessageBase<
  typeof UnityCommandOfflineURLDataReceived
>;

export type RN2UMessage =
  | RN2UMessageEcho
  | RN2UMessageReset
  | RN2UMessageLoadConfigFile
  | RN2UMessageLoadConfigFromJson
  | RN2UMessageDataExportReceived
  | RN2UMessageOfflineURLDataReceived;
