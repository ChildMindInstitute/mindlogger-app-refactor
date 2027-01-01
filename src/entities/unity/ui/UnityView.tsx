import { FC, useLayoutEffect } from 'react';
import { UIManager } from 'react-native';

import RNUnityView from '@azesmway/react-native-unity';

import { bannerActions } from '@app/entities/banner/model/slice';
import { UnityPipelineItem } from '@app/features/pass-survey/lib/types/payload';
import { palette } from '@app/shared/lib/constants/palette';
import { useAppDispatch } from '@app/shared/lib/hooks/redux';
import { Spinner } from '@app/shared/ui/Spinner';
import { Text } from '@app/shared/ui/Text';
import { UnityResult } from '@entities/unity/lib/types/unityType.ts';

import { UnityErrorModal } from './UnityErrorModal';
import { useMeritOfflinePreparation } from '../lib/hook/useMeritOfflinePreparation';
import { useUnityLifecycle } from '../lib/hook/useUnityLifecycle';
import { OfflineResourceLinks } from '../lib/offline/buildOfflineResourceLinks';

type Props = {
  // The Unity item's id, used to find its downloaded offline files.
  itemId?: string;
  payload: UnityPipelineItem['payload'];
  onResponse?: (response: UnityResult) => void;
  onError?: () => void;
  nextActivityName?: string;
};

/**
 * Checks whether a MERIT task's images and audio are on the device before
 * Unity opens, then shows the Unity screen. If they are, it gets the list of
 * local files to hand to Unity; if not, Unity loads from the web as before.
 */
export const UnityView: FC<Props> = props => {
  const preparation = useMeritOfflinePreparation(
    props.itemId,
    props.payload.file,
  );

  // Checking the files: a quick local check. Opaque, like the cover used
  // while Unity loads.
  if (preparation.status === 'preparing') {
    return <Spinner withOverlay isVisible overlayColor={palette.surface} />;
  }

  // "ready" hands Unity the local files. Otherwise Unity opens as before and
  // handles missing files itself.
  return (
    <UnityScreen
      {...props}
      offlineResourceLinks={
        preparation.status === 'ready' ? preparation.links : undefined
      }
    />
  );
};

type UnityScreenProps = Props & {
  offlineResourceLinks?: OfflineResourceLinks;
};

const UnityScreen: FC<UnityScreenProps> = props => {
  const compiledWithRNUnityView = !!(
    UIManager as never as Record<string, unknown>
  ).RNUnityView;

  const {
    rnUnityViewRef,
    unityViewKey,
    lockOrientation,
    isUnityUnresponsive,
    isStaleFrameCovered,
    failureMode,
    flowId,
    showErrorModal,
    isQuitBeforeMount,
    handleErrorModalDismiss,
    handleRestartActivity,
    handleMessageFromUnity,
    handlePlayerUnload,
    handlePlayerQuit,
  } = useUnityLifecycle({
    payloadFile: props.payload.file,
    offlineResourceLinks: props.offlineResourceLinks,
    onResponse: props.onResponse,
    onError: props.onError,
  });

  // Opaque, so a previous task's last frame can't show through (M2-11244).
  const staleFrameCover = (
    <Spinner
      withOverlay
      isVisible={isStaleFrameCovered}
      overlayColor={palette.surface}
    />
  );

  const errorModal = (
    <UnityErrorModal
      visible={showErrorModal}
      onDismiss={handleErrorModalDismiss}
      onRestart={handleRestartActivity}
      canRestart={failureMode === 'unloaded'}
      isFlow={!!flowId}
      nextActivityName={props.nextActivityName}
    />
  );

  const dispatch = useAppDispatch();

  useLayoutEffect(() => {
    dispatch(bannerActions.setBannersHidden(true));
    return () => {
      dispatch(bannerActions.setBannersHidden(false));
    };
  }, [dispatch]);

  if (!compiledWithRNUnityView) {
    // TODO: Render some dummy/placeholder UI to bypass the activity
    return (
      <>
        <Text fontSize={16} lineHeight={24}>
          RNUnityView missing from compiled binary!
        </Text>
        {errorModal}
      </>
    );
  }

  if (!unityViewKey) {
    // No Unity view yet: first render, restarting, or waiting to attach to the
    // kept-alive engine (M2-11244).
    return (
      <>
        {staleFrameCover}
        {errorModal}
      </>
    );
  }

  if (isQuitBeforeMount) {
    return (
      <>
        <Spinner withOverlay isVisible={isUnityUnresponsive} />
        {errorModal}
      </>
    );
  }

  return (
    <>
      <RNUnityView
        key={unityViewKey}
        testID="merit-unity-view"
        ref={rnUnityViewRef}
        // eslint-disable-next-line react-native/no-inline-styles
        style={{ flex: 1 }}
        androidLockOrientation={lockOrientation}
        onPlayerUnload={handlePlayerUnload}
        onPlayerQuit={handlePlayerQuit}
        onUnityMessage={result => {
          handleMessageFromUnity(result.nativeEvent.message);
        }}
      />
      {staleFrameCover}
      <Spinner withOverlay isVisible={isUnityUnresponsive} />
      {errorModal}
    </>
  );
};
