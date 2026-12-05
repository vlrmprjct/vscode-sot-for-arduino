# Contributing

Plain JavaScript, no dependencies, no build step. VS Code 1.90 or newer, Node 20 or newer for tests and packaging
(CI uses Node 26). Tests and packaging are npm scripts in `package.json`.

## Run and debug

Open this folder in VS Code and press **Ctrl+F5** to start an Extension Development Host. Set
`arduinoSot.root` to an SoT folder in your user settings, or let the extension set one up on first start.

## Tests

Plain Node, no framework, not part of the package. The tests load the real modules, `test/support/vscodeMock.js`
stands in for the VS Code API (dialogs, terminals and quick picks in `test/support/vscodeWindowMock.js`),
`test/support/writeGuard.js` stops writes outside the allowed folders. A test that throws fails alone, the others
still run.

```
npm test                      unit + cli
npm run test:unit             without arduino-cli (~4 s)
npm run test:cli              with the arduino-cli of the SoT folder in ARDUINO_SOT
npm run test:projects         compiles the projects in test/projects (~1 min)
npm run test:firststart       first start in an empty temp folder, downloads catalogs (~40 s)
npm run test:all              everything
```

Suites can be combined: `npm test -- unit projects`.

The integration suites need a SoT folder in the environment variable `ARDUINO_SOT`, set up like
`.github/workflows/integration.yml` does it. Take a folder only for the tests, not the one you work with: the tests
write into it. Without it, `cli`, `projects` and `firststart` are skipped, in CI (environment variable `CI`) they
fail instead.

Tests do not depend on the computer they run on. Every test gets an empty home folder (no Arduino IDE, no VS Code
settings of the computer) and may write only into the temp folder, `test/projects` and `ARDUINO_SOT`. Unit tests
must not use the network. A test that breaks one of these rules fails, so does one that ends without a single
check or whose tree view VS Code could not show.

`test/projects` holds four blink sketches. `uno`, `leonardo` and `attiny85` report every LED switch on the
serial monitor and take a new interval in ms as input, so one sketch covers output, input and timestamps.
`attiny85-blink` only blinks the debug LED on PB0, for a first test after burning the bootloader. `projects` needs
Arduino AVR Boards and ATTinyCore in the SoT folder. Open one of the folders in the Extension Development Host to
try the extension by hand.

Besides behavior, the tests check:

- **translations**: every text has a German translation, no leftovers, placeholders kept
- **manifest**: every command, menu and keybinding in `package.json` exists

## Package

```
npm run package
code --install-extension sot-for-arduino-<version>.vsix
```

`npm run package` runs [vsce](https://github.com/microsoft/vscode-vsce) through `npx`, nothing is installed in the
project. Files listed in `.vscodeignore` stay out of the VSIX, `npx @vscode/vsce ls` shows what goes in.

Links and images in `readme.md` use relative paths (`docs/images/overview.png`), so they work on every branch on
GitHub. vsce makes them absolute to `main` in the package (`--githubBranch main`), because VS Code shows the readme
without the repository files.

## Branches and releases

```
main ──────────────────────────────────●───────►  released versions only
  │                                    ↑ pull request, CI + Integration green
  ├─ feature/… ──┬──► develop          │
  ├─ bugfix/…  ──┤    (collect, test)  │
  │              └──► release/v0.2.0 ──┘  (version raised)
  │
  └──► develop after every release
```

1. `feature/<name>` and `bugfix/<name>` start from `main`, so they carry nothing untested from `develop`.
2. Every branch goes into `develop` first (pull request with green CI) and is tested there by hand.
3. Branches that proved themselves are merged into `release/v<version>`, the same branches, not `develop` itself.
4. On the release branch raise `version` in `package.json`.
5. Pull request `release/v<version>` → `main`. Only release branches are accepted. When CI and Integration pass,
   merge.
6. The Release workflow tags `v<version>` on `main` and creates a GitHub release with the VSIX.
   Then the Publish workflow waits for the approval in the environment `marketplace` and uploads the same VSIX to
   the VS Code Marketplace.
7. Merge `main` into `develop` and delete the release branch and the released feature and bugfix branches.

| Workflow | Runs on | Does |
|---|---|---|
| `ci.yml` | pull requests to `develop` and `main` (not `main` → `develop`) | unit tests on Windows and Linux; for `main` also: only `release/*`, version not released yet (no tag `v<version>`), VSIX build |
| `integration.yml` | pull requests to `main`, by hand | sets up an SoT folder with the tested arduino-cli, AVR Boards and ATTinyCore, runs `cli`, `projects` and `firststart` |
| `release.yml` | push to `main` | builds the VSIX, tag and GitHub release |
| `publish.yml` | after a successful `release.yml`, by hand with a tag | after approval in the environment `marketplace`: uploads the VSIX of the GitHub release to the Marketplace (trusted publishing, no token) |

`publish.yml` starts only from the default branch `develop`, so it gets there before the release, as every branch
does. The trusted publishing policy of the publisher `vlrmprjct` names `publish.yml` and the environment
`marketplace`; renaming either one needs a new policy in the Marketplace.

Uploading to a real board is not part of CI, test it by hand before the pull request to `main`.

## Icon

`media/icon.svg` is the source of `media/icon.png` (256 × 256, transparent). After a change render the PNG with
headless Edge, in PowerShell in the repository folder:

```powershell
Start-Process "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe" -Wait -ArgumentList `
    '--headless=new', "--user-data-dir=`"$env:TEMP\sot-icon`"", '--disable-gpu', '--hide-scrollbars',
    '--default-background-color=00000000', '--window-size=256,256',
    "--screenshot=`"$PWD\media\icon.png`"", "`"$PWD\media\icon.svg`""
```

The own `--user-data-dir` matters: without it a running Edge takes over the call and ignores `--screenshot`.

## Translations

English is the source language, German comes from language files (VS Code standard):

| Texts in | English | German |
|---|---|---|
| code: `vscode.l10n.t('Text {0}', value)` | the text in the code | `l10n/bundle.l10n.de.json` |
| `package.json`: `%key%` | `package.nls.json` | `package.nls.de.json` |

A translatable text has to be one literal in single quotes. `npm run l10n` lists all texts of the code.

## New arduino-cli version

1. Install the new version with **Arduino: Install/Update arduino-cli**.
2. Run `npm run test:all`.
3. If everything passes, raise `TESTED_CLI_VERSION` in `src/setup/cliInstaller.js`.

The cli test fails as long as the installed and the tested version differ.

## Structure

| File | Purpose |
|---|---|
| `src/extension.js` | entry point: connects the modules, registers the commands (`withSetup`, `withProject`) |
| `src/common/settings.js` | read and save the `arduinoSot.*` settings |
| `src/common/jsonFile.js` | read and write JSON files |
| `src/common/commandFlow.js` | command flow: cancel with Esc, errors as one message |
| `src/common/quickPick.js` | quick picks: cancel with Esc, list that updates while loading |
| `src/common/yamlText.js` | parse single values and lists of `arduino-cli.yaml` |
| `src/common/versions.js` | version comparison |
| `src/common/folders.js` | compare folders, without case on Windows |
| `src/cli/cli.js` | run arduino-cli: paths, environment, JSON with time limit, progress, shell commands |
| `src/cli/cliProcess.js` | child processes: text output, cancel, stop together with their tools |
| `src/cli/cliLog.js` | every arduino-cli call with its duration in the log channel, shown with log level Debug |
| `src/cli/cliLock.js` | lock against parallel arduino-cli tasks, background tasks give way, waiting is shown |
| `src/cli/installation.js` | installations: under the lock, port watcher paused |
| `src/cli/outputFilter.js` | filter the output line by line (`buildOutput: detailed`) |
| `src/cli/progressMessage.js` | progress notification: last output line and elapsed time |
| `src/project/projects.js` | active project, find and create projects |
| `src/project/project.js` | one project: `.vscode/arduino.json`, board, options, sketch and build folder |
| `src/project/newSketch.js` | new sketch: folder, `.ino`, `arduino.json`, board, open |
| `src/project/arduinoWorkspace.js` | detect whether the workspace contains an Arduino project |
| `src/monitor/monitor.js` | serial monitor: on/off, pause for uploads, baud rate |
| `src/monitor/monitorSession.js` | one monitor run: pseudoterminal and arduino-cli process |
| `src/monitor/monitorConsole.js` | monitor console: fixed input row, output scrolls above, line endings |
| `src/monitor/terminalText.js` | terminal text: line breaks, dim, red |
| `src/setup/sotSetup.js` | setup: first start, SoT folder, catalogs, basic setup |
| `src/setup/cliInstaller.js` | install or update arduino-cli, tested version |
| `src/setup/cliDownload.js` | download arduino-cli and check it against the published checksum |
| `src/setup/cliConfig.js` | default `arduino-cli.yaml`, board sources from older installations |
| `src/setup/sotTools.js` | add board source, edit configuration, CLI terminal, clean download cache |
| `src/setup/legacyExtension.js` | warn once when the former Arduino Community extension is enabled as well |
| `src/ide/arduinoIde.js` | find the installed Arduino IDEs (2, 1.8, 1.8 Store) and their folders, menu visibility |
| `src/ide/arduinoIdeLink.js` | point the Arduino IDE 2 at the SoT folder, import its packages first if wanted |
| `src/ide/arduinoImport.js` | import board packages or libraries of an Arduino IDE, copy without overwriting |
| `src/ide/importFilter.js` | what an import copies: no work folders, skip installed board packages and libraries |
| `src/board/boardData.js` | board names, details, options and ports from arduino-cli (cached) |
| `src/board/portSelection.js` | select the port, with port type and USB id |
| `src/board/portWatcher.js` | connected ports via `arduino-cli board list --watch`: status bar mark and port list |
| `src/board/watchOutput.js` | reads the watcher output: port reports and the debug log line that the discoveries run |
| `src/board/boardSelection.js` | select board, port, options and programmer |
| `src/board/uploadMethod.js` | board without bootloader: Upload uses the programmer |
| `src/build/build.js` | compile, upload, pre-/postbuild, burn bootloader |
| `src/build/buildOutput.js` | `buildOutput` setting: arguments and line filter |
| `src/build/memoryUsage.js` | flash and RAM usage from the compiler output, per project |
| `src/build/problems.js` | compiler errors and warnings in the Problems view, per project |
| `src/build/intellisense.js` | `c_cpp_properties.json` from `compile_commands.json` |
| `src/build/compileCommand.js` | parse one `compile_commands.json` entry: compiler, include paths, defines |
| `src/views/projectChanges.js` | one "active project changed" event with the project, read once for status bar and project view |
| `src/views/statusBar.js` | status bar (`full`/`compact`, left/right, color) |
| `src/views/projectMenu.js` | project menu: all project actions in one list |
| `src/views/buildActions.js` | icon and shortcut of Compile and Upload, shared by status bar and project menu |
| `src/views/projectTexts.js` | board, port, programmer and monitor icon as status bar, project view and project menu show them |
| `src/views/projectView.js` | sidebar view "Project" |
| `src/packages/packageViews.js` | register the two package views and their commands |
| `src/packages/packageView.js` | one package view: cache, loading, search |
| `src/packages/packageTree.js` | tree of a package view: search hits, updates, groups, packages |
| `src/packages/packageActions.js` | install, update, remove, pick version, update all |
| `src/packages/boardSource.js` | data source board packages |
| `src/packages/librarySource.js` | data source libraries |
| `src/packages/packageItems.js` | look of the entries (icon, text, tooltip), search ranking |
