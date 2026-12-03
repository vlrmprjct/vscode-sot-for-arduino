# SoT for Arduino

[![Release](https://img.shields.io/github/v/release/vlrmprjct/vscode-sot-for-arduino?label=release&color=00878F)](https://github.com/vlrmprjct/vscode-sot-for-arduino/releases/latest)
[![CI](https://github.com/vlrmprjct/vscode-sot-for-arduino/actions/workflows/ci.yml/badge.svg)](https://github.com/vlrmprjct/vscode-sot-for-arduino/actions/workflows/ci.yml)
[![Last commit](https://img.shields.io/github/last-commit/vlrmprjct/vscode-sot-for-arduino)](https://github.com/vlrmprjct/vscode-sot-for-arduino/commits/main)
[![Issues](https://img.shields.io/github/issues/vlrmprjct/vscode-sot-for-arduino)](https://github.com/vlrmprjct/vscode-sot-for-arduino/issues)
[![License](https://img.shields.io/github/license/vlrmprjct/vscode-sot-for-arduino)](https://github.com/vlrmprjct/vscode-sot-for-arduino/blob/main/license.txt)

**Arduino in VS Code without the Arduino IDE.** Compile, upload, read the serial port and manage boards and
libraries, built on the official [arduino-cli](https://arduino.github.io/arduino-cli/).

Everything the toolchain needs (arduino-cli, board packages, libraries, configuration) lives in **one folder of your
choice**, the *single source of truth*. Put it in a synced folder and every computer uses the same setup.

![Project view, board packages and libraries in the sidebar, board, port and memory usage in the status bar](docs/images/overview.png)

- [Highlights](#highlights)
- [Quick start](#quick-start)
- [How it compares](#how-it-compares)
- [Features](#features)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Settings](#settings)
- [Project file](#project-file)
- [The SoT folder](#the-sot-folder)
- [arduino-cli version](#arduino-cli-version)
- [Requirements](#requirements)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [License](#license)

## Highlights

- **One portable folder.** Nothing scattered across AppData or Documents. A new computer only needs the folder.
- **Multi-root workspaces.** Twenty projects in one workspace? The active project follows the file you edit.
- **Your projects keep working.** Uses `.vscode/arduino.json`, the file of the former Arduino extension.
- **Native and lightweight.** Status bar, tree views and quick picks, no webviews. Plain JavaScript, no dependencies.
- **Shares packages with the Arduino IDE 2.** Point the IDE at the SoT folder and both use one copy of every board
  package instead of two.

## Quick start

1. Open a folder that contains a sketch, or run **Arduino: New Sketch**.
2. In the sidebar click **Set Up SoT for Arduino** and choose a folder. The extension downloads arduino-cli and
   offers the basic setup: Arduino AVR Boards and the standard libraries, about 150 MB. If a part of it is
   missing later, **Install Basic Setup** in the menu of both views adds only the missing part.
3. Pick board and port in the status bar and upload with <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>U</kbd>.

> If the Arduino Community extension (vscode-arduino) is installed, uninstall it. Both use the same shortcuts and
> the same project file, and it writes board and port of every project into the first workspace folder.
> SoT for Arduino points this out once at the start.

## How it compares

In short: SoT for Arduino is strong at many projects in one workspace, per-project settings and a portable
toolchain. The Arduino IDE 2 and VS Arduino are ahead with a serial plotter, an examples browser and debugging.

The full side-by-side with the Arduino IDE, PlatformIO and other VS Code extensions is in
[docs/comparison.md](docs/comparison.md).

## Features

### Build and upload

- Compile, upload, upload using a programmer, burn the bootloader.
- Boards without a bootloader (ATtiny85 with "No bootloader") upload with the programmer automatically,
  like the Arduino IDE.
- Optional shell commands before and after the build (`prebuild`, `postbuild`), cancellable in the progress.
- Every long task shows its last output line and the elapsed time, and has a cancel button.

### Problems and IntelliSense

- Compiler errors and warnings appear in the **Problems** view, clickable and underlined, also in `.ino` files.
- Flash and RAM usage of the last build in the status bar, highlighted from 90 %.
- `c_cpp_properties.json` is generated from the real compiler flags of the board, so the
  [C/C++ extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode.cpptools) knows every
  include path and define.

### Serial monitor

- Input line fixed at the bottom of the terminal, the board output scrolls above it.
- Line ending selectable, optional timestamp for every received line.
- Pauses while uploading and comes back afterwards.

### Board packages and libraries

- Two views in the sidebar: search, install, update, choose another version, remove.
- Updates are marked, **Update All** updates everything with one click.
- Fast start: the views show the last known list at once. The catalogs are checked for updates once a day,
  a few minutes after the start, in the background. **Refresh** checks at once.
- Add a board source (additional URL) with an input field, no YAML editing.
- **Clean Download Cache** frees the space of archives that are no longer needed.

### Coming from the Arduino IDE

- Board sources (additional URLs) of an installed Arduino IDE are taken over automatically.
- **Import Board Packages / Libraries from Arduino IDE** copies them instead of downloading them again.
  IDE 2, IDE 1.8 and the Microsoft Store version are found, including custom sketchbook folders.
  Board packages and libraries that are already in the SoT folder are skipped.
- **Let Arduino IDE Use the SoT Folder** points IDE 2 at the SoT folder. It offers to import the board packages and
  libraries of the IDE first. Afterwards the old data folder of the IDE (often several GB) can be deleted.
- These commands only appear when a matching Arduino IDE is installed.

## Keyboard shortcuts

| Action | Windows / Linux | macOS |
|---|---|---|
| Compile | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>R</kbd> | <kbd>⌥</kbd><kbd>⌘</kbd><kbd>R</kbd> |
| Upload | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>U</kbd> | <kbd>⌥</kbd><kbd>⌘</kbd><kbd>U</kbd> |

All commands are in the Command Palette under **Arduino:**. The status bar and the **Project** view in the sidebar
offer the same actions with one click.

## Settings

| Setting | Default | Description |
|---|---|---|
| `arduinoSot.root` | | The SoT folder. |
| `arduinoSot.buildOutput` | `normal` | `normal`: errors, warnings, memory usage. `detailed`: plus build steps, libraries and upload tool. `verbose`: everything. |
| `arduinoSot.newSketchFolder` | | Sketch folder of a new project. Empty: `Name/Name.ino`. `code`: `Name/code/code.ino`. |
| `arduinoSot.defaultBaudrate` | `115200` | Serial monitor baud rate until one is chosen per project. |
| `arduinoSot.monitorLineEnding` | `lf` | Appended to a line sent with Enter: `lf`, `crlf`, `cr`, `none`. |
| `arduinoSot.monitorTimestamp` | `false` | Prefix every received line with the time. |
| `arduinoSot.statusBar` | `full` | `compact` shows only board · port, compile and upload. A click opens the project menu. |
| `arduinoSot.statusBarAlignment` | `left` | `right` moves the entries to the right side. |
| `arduinoSot.statusBarColor` | `true` | Entries in Arduino teal. The color is the theme color `arduinoSot.statusBarForeground`. |

Single status bar entries can be hidden with a right click on the status bar.

## Project file

A project is a folder with `.vscode/arduino.json`. Board, port and options are written by the extension,
the other fields are optional.

| Field | Meaning |
|---|---|
| `sketch` | Main sketch file, relative to the project folder. |
| `board` | FQBN, e.g. `arduino:avr:leonardo`. |
| `configuration` | Board options, `key=value,key=value`. |
| `port` | e.g. `COM10` or `/dev/ttyUSB0`. |
| `programmer` | For *Upload Using Programmer*, *Burn Bootloader* and boards without bootloader. |
| `output` | Build folder, default `build`. |
| `prebuild`, `postbuild` | Shell command before and after compiling. |
| `buildPreferences` | `[["key", "value"]]`, passed to arduino-cli as `--build-property`. |

arduino-cli requires the main file to be named like its folder. If it is not, the extension offers to rename it.

## The SoT folder

```
<SoT>/
  arduino-cli.yaml   board sources and other arduino-cli settings
  cli/               arduino-cli
  boards/            board packages, toolchains, catalogs
  libraries/         your libraries
  downloads/         download cache, safe to delete
```

The folders are passed to arduino-cli as environment variables. `arduino-cli.yaml` contains no paths, so the
folder can be moved or synced freely.

## arduino-cli version

The extension reads the output of arduino-cli, which can change between versions. It therefore installs the version
it was tested with (currently 1.6.0). **Arduino: Install/Update arduino-cli** also offers the latest version,
marked as untested.

## Requirements

- VS Code 1.90 or newer.
- An internet connection for the first setup and for installing packages.
- Optional: the C/C++ extension for IntelliSense.

## Known limitations

- No serial plotter, no debugger, no examples browser.
- Tested on Windows with AVR and ESP32 boards, ATtiny compiles. Linux, macOS and network (OTA) uploads are untested.
- Board packages can only be imported from an Arduino IDE on the same operating system.

## Contributing

Building, tests and the code structure are described in [contributing.md](contributing.md).
Bugs and ideas: [issues](https://github.com/vlrmprjct/vscode-sot-for-arduino/issues).

## License

MIT. SoT for Arduino is an independent project, not affiliated with or endorsed by Arduino.
"Arduino" is a trademark of Arduino SA.
