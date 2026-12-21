# Unity Integration

Integration with Unity is implemented by `https://github.com/azesmway/react-native-unity`,
which renders a Unity scene from an export from the Unity project.

The `react-native-unity` also has some limitations related to iOS Simulator
compatibility and requirements for exporting the Unity project itself.

## Unity Setup

1. Install Unity Hub
   1. Go to unity.com
   2. Click on Download Unity
   3. Select the install for your system, i.e Apple Silicon, Linux, Windows, etc.
2. Open Unity Hub
3. Click on Installs in the left sidebar
4. Click on the **Install Editor** button in the middle of the screen
5. Install version 6000.3.13f1
   1. Make sure both Android Build Support and iOS Build Support are both checked
6. Open the project in Unity
   1. If not open, Open Unity Hub
   2. Click on Projects in the left toolbar
   3. Click the Add dropdown and select, Add Project from Disk
   4. Find the project, and add it
   5. If you run into issues opening the project delete the Library folder and the Packages/packages-lock.json
7. Build the project
   1. Go to File > Build Profiles
   2. Click on AndroidReactNative under Build profiles
   3. If you see a button "Switch Profile" then click on that otherwise click on Export
   4. Save the export in ./Builds/android
   5. Copy the contents of ./Builds/android to the React Native Curious project at `<repo>/unity/builds/android/`
8. Run the Curious app on Android (requires ARM64 emulator or physical device)
   1. `export BUILD_WITH_UNITY=1`
   2. `yarn install`
   3. `yarn start` - this will start Metro
      - Since Metro is running in the current terminal you'll need to open another terminal for the next commands
   4. `export BUILD_WITH_UNITY=1`
   5. `yarn android:dev`

## Compatibility Issues and Unity Export Requirements

### iOS Concerns

The `react-native-unity` package is NOT compatible with the iOS Simulator. This
means any testing with a version of the app built with Unity artifacts must be
done using a real device.

The `UnityFramework.framework` for iOS exported from Unity is portable. This
means the export can be made anywhere and would still be usable to create an
iOS build with Unity artifacts. This also means the machine that's creating the
iOS build do not need to have Unity installed.

### Android Concerns

The `react-native-unity` package is compatible with the Android emulator.

The Android export of the Unity project is NOT portable. This means in order to
create an Android build with Unity artifacts, the Android export must be done
on the same machine that's performing the build for the app (and thus Unity
must also be installed on that machine).

## Link/Unlink Utilities and Procedures

Due to the aforementioned concerns with iOS and Android, certain precaution
are taken to ensure by defualt the app is not built with Unity artifacts. This
would allow any developers not working on Unity related tasks to continue to
use any simulator/emulator without any issues.

The `postinstall` script in `package.json` is updated to run a script to
"unlink" Unity artifacts from the app's build process:

* the `source_files` and `vendored_frameworks` attributes are commented out
  from `react-native-unity`'s podspec file
  * this excludes Unity artifacts from the iOS build
* the `android` directory inside `react-native-unity` is renamed to
  `android.disabled`
  * this excludes Untiy artifacts from the Android build

The `postinstall` script also includes an automatic patch to update the
`UPlayer.java` inside `react-native-unity` to ensure compatibility with Unity 6
(see https://github.com/azesmway/react-native-unity/issues/123#issuecomment-2508887728).

## Building with Unity Artifact

Before the app can be built, prepare iOS and Android platform specific
artifacts:

**iOS Artifact**

1. Open the Unity project in Unity 6
2. Create an iOS export
   * The iOS export must be made with a minimal iOS version of `15.6`
3. Open and build the exported XCode project
4. Set Target Membership of the `Data` directory to `UnityFramework`
5. Set Header Visibility of `Libraries/Plugins/iOS/NativeCallProxy` to `Public`
6. Build the `UnityFramework` product
7. Place the built `UnityFramework.framework` at `<repo>/unity/build/ios/UnityFramework.framework`

**Android Artifact**

1. Open the Unity project in Unity 6
2. Create an Andriod export
   * Ensure the `Export Project` checkbox is checked
   * In "Player Settings":
     * Set "Scripting Backend" to `IL2CPP`
     * Set "Target Architecture" to ONLY `ARM64`
3. Place the Android export at `<repo>/unity/build/android`

**Build Mobile App**

Run the follow commands to prepare the build:

```
$ yarn
$ yarn clean:ios
$ yarn unity:relink
$ yarn pods:reinstall
```

... the `yarn` (i.e. `yarn install`) command will trigger the `postinstall`
which will "unlink" the Unity artifacts from the build. This is why we have to
also run the `relink-react-native-unity.sh` script to relink them.

To build for iOS, run: `$ yarn ios`.

To build for Android, run: `$ yarn android`.

## Building without Unity Artifact

Run the follow commands to prepare the build:

```
$ yarn
$ yarn clean:ios
$ yarn pods:reinstall
```

... the `yarn` (i.e. `yarn install`) command will trigger the `postinstall`
which will "unlink" the Unity artifacts from the build.

To build for iOS, run: `$ yarn ios`.

To build for Android, run: `$ yarn android`.

## Offline MERIT tasks

A MERIT task's config lists the images and sounds it uses as web URLs. So the
task can run without internet, the app downloads those files ahead of time
and tells Unity where the local copies are. The code lives in
`src/entities/unity/lib/offline/`.

```
Refresh (online)  -> find MERIT items -> download images/audio -> save files + record
App start / back to foreground / back online -> download whatever is still missing
Task opens        -> check files are ready -> send Unity the file list -> Unity loads locally
```

### Config layout

Resources are grouped into sets. Each resource in a set (a "root") has one
field per resource type; the field matching the set's type links (`rid`) to a
reference in `references.RefIds`, and the reference holds the data, including
the URLs. The other fields are `-2` (no link). `parseMeritConfig` follows these
links and returns one entry per image or audio URL.

```jsonc
{
  "m_TaskData": {
    "m_task2d": {
      "m_listResourceSets": [
        {
          "getName": "Maske",              // set name
          "m_resourceType": 4,             // set type (4 = Mask)
          "m_listResourceSetRoots": [
            {
              "m_maskRes":       { "rid": 1003 },  // links to reference 1003
              "instructionsRes": { "rid": -2 },    // -2 = no link
              "fixationRes":     { "rid": -2 },
              "criticalRes":     { "rid": -2 },
              "compoundRes":     { "rid": -2 }
            }
          ]
        }
      ]
    }
  },
  "references": {
    "RefIds": [
      {
        "rid": 1003,
        "data": {
          "m_sName": "0 New Mask",                  // resource name
          "m_sImageURL": "https://.../DotMask.png", // image to download
          "m_sAudioURL": "https://.../spell.mp3"    // audio to download
        }
      }
    ]
  }
}
```

A config may start with a line of plain text (e.g. `New Task Data`) before the
JSON; the parser skips it. Configs saved before roughly September 2025 put the
URLs directly inside each root instead of using `references`; the parser
doesn't read that older layout.

GitHub page links (`github.com/.../blob/...`) are rewritten to raw-file links
before downloading (`toDownloadUrl`), the same way Unity does.

### Where files are stored

Files go in the app's documents folder (not the cache folder, which iOS can
clear at any time), one folder per MERIT item, named by a hash of the URL:

```
<documents>/merit/<item id>/<hash of url>.png
<documents>/merit/<item id>/<hash of url>.mp3
```

Paths are stored relative to the documents folder and only turned into full
paths when needed, because on iOS the documents folder's full path can change
when the app updates. A file is written to a temporary `.download` name and
only renamed once complete, so a file at its real path is always whole.

### Download record

`MeritOfflineRecord` keeps one entry per MERIT item in MMKV
(`merit_offline-storage`), saying what was downloaded and from what:

```jsonc
{
  "appletId": "<applet id>",
  "configHash": "1203948571",     // fingerprint of the config the files came from
  "appletVersion": "2.1.0",       // version the files were downloaded for
  "assets": [
    { "resourceSetType": 4, "resourceSetName": "Maske", "resourceName": "0 New Mask",
      "kind": "image", "url": "https://.../DotMask.png",
      "relativePath": "merit/<item id>/1815549487.png" }
  ],
  "complete": true
}
```

A download goes `start` (fresh entry, no files) -> `addAsset` (once per file as
it lands) -> `markComplete` (every file is in). A record that's complete and
matches the config being loaded, with every file still on disk, is up to date
(`checkMeritOfflineReady`, used by both the refresh and the task launch). A
resumed activity keeps running the config from when it was started, which can
be older than the current one. The saved `appletVersion` is only a note of
which version the files came from.

### Resuming downloads

Downloads can be cut short when the app is backgrounded or killed, so the app
finishes any missing ones on app start, back to foreground and back online
(`useResumeMeritOfflineDownloads`).

### When a task opens

`prepareMeritOffline` runs before the Unity screen mounts:

| Situation | Result |
| --- | --- |
| Files on the device, complete and current | `ready`: send Unity the file list |
| Not ready | `not-ready`: open Unity without the list; if online, download in the background for next time (except when the files are just `outdated`: refresh handles that, and a resumed activity's older config must not replace the current files) |
| No item id, applet version or config | `skipped`: open Unity as before |

Without the list, Unity loads from the web, or shows its own error if
offline. Normally the background refresh has already downloaded everything,
so this is a quick local check.

Reaching the task offline also needs the applet's base info, which the
activity list waits for. The refresh saves it for every applet in the
background (`RefreshAppletService`), and a reminder tap falls back to that
saved copy when offline (`getAppletBaseInfoWithFallback`).

### File list sent to Unity

Right before each `LoadConfigFile` (Android may send it more than once), the
app sends `OfflineURL_DataRecieved` (Unity's spelling) with this JSON in
`m_sAdditionalInfo`. Unity doesn't reply. One entry
per resource, image and audio side by side; a side the resource doesn't have
is `""`. Paths are `file://` URLs because Unity loads them with
`UnityWebRequest`, which treats a plain path as a web address.

```jsonc
{
  "m_listOfflineResourceLinks": [
    {
      "m_resourceSetType": 4,
      "m_sResourceSetName": "Maske",
      "m_sResourceName": "0 New Mask",
      "m_sResourcePath": "file:///.../merit/<item id>/1815549487.png",       // replaces m_sImageURL
      "m_sAudioResourceLink": "file:///.../merit/<item id>/1584005407.mp3"   // replaces m_sAudioURL
    }
  ]
}
```

Unity matches entries to resources by `m_sResourceName` only (not the set), so
two resources with the same name in different sets may get each other's files.
It waits up to 4 seconds after loading the config for a list before falling
back to the web.

### Cleanup

| When | What gets deleted |
| --- | --- |
| After a re-download | Files in the item's folder the new config no longer uses |
| A MERIT item removed from an applet | That item's folder and record (only on fresh server data) |
| An applet removed from the user's list | Every item folder and record for that applet |
| A different user logs in | The whole `merit/` folder and every record (logging out alone keeps them, like other app data) |
