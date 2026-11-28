# How SoT for Arduino compares

There are several ways to write Arduino code in VS Code, and the Arduino IDE is still a good choice for many people.
This page is an honest look at where SoT for Arduino fits in: what it does well, where others are ahead, and
what is still missing.

Last checked: November 2026.

- [The short version](#the-short-version)
- [At a glance](#at-a-glance)
- [Where SoT for Arduino stands out](#where-sot-for-arduino-stands-out)
- [Where others are ahead](#where-others-are-ahead)
- [On the roadmap](#on-the-roadmap)
- [How this was checked](#how-this-was-checked)
- [Links](#links)

## The short version

SoT for Arduino is for you if you keep several sketches in one workspace, want every project to remember its own
board and port, or like the idea of your whole toolchain living in one folder you can sync or carry around.

Look elsewhere if you need a serial plotter, an examples browser or a hardware debugger today. The Arduino IDE 2
and VS Arduino have all three, and PlatformIO covers debugging and much more.

## At a glance

| | SoT for Arduino | Arduino IDE 2 | Arduino Community Edition | VS Arduino | ArduinoFlash | PlatformIO |
|---|---|---|---|---|---|---|
| Built on | arduino-cli | arduino-cli | arduino-cli | arduino-cli | arduino-cli | own build system |
| Actively maintained | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | last release 2024 (0.7.2) | $\color{green}{\textsf{yes}}$ | early (0.1.0) | $\color{green}{\textsf{yes}}$ |
| Several projects in one workspace | $\color{green}{\textsf{yes}}$ | one sketch per window | first folder only | first folder only | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Board and port saved per project | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$, one global setting | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Opens existing `arduino.json` projects | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ |
| Toolchain in one portable folder | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ |
| Board and library manager | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | three fixed cores | $\color{green}{\textsf{yes}}$ |
| Serial monitor | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ |
| Serial plotter | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | via extensions |
| Debugger | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ (ARM) | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ (ARM, debug probe) | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Examples browser | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| IntelliSense setup | $\color{green}{\textsf{yes}}$ | built in | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Errors in the Problems view | $\color{green}{\textsf{yes}}$ | built in | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Upload with programmer, burn bootloader | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | $\color{green}{\textsf{yes}}$ | programmer can be selected | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Pre- and post-build commands | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{green}{\textsf{yes}}$ |
| Shares packages with the Arduino IDE | $\color{green}{\textsf{yes}}$ | – | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ | $\color{red}{\textsf{no}}$ |
| User interface | native VS Code views | own app | webviews | webviews | webview | webviews |
| Tested on | Windows | all | all | all | all | all |

## Where SoT for Arduino stands out

**Many projects, one workspace.** Open twenty sketches side by side and the extension follows whichever file you are
editing: board, port, build and monitor all switch with it. Most other VS Code extensions only look at the first
folder.

**Each project remembers its board.** Board, port, options and programmer live in `.vscode/arduino.json` next to the
sketch. Switching from an Uno to an ATtiny doesn't mean picking everything again.

**One folder for everything.** arduino-cli, board packages and libraries sit in a single folder of your choice instead
of being spread over AppData and Documents. Sync it, and a new computer is ready the moment the folder arrives.

**Plays well with the Arduino IDE.** It can import what your IDE already installed, and point the IDE 2 at the same
folder so both share one copy of every board package.

**Small details that save time.** Boards without a bootloader upload through the programmer on their own. The serial
monitor steps aside during an upload and comes back afterwards. Flash and RAM usage show up in the status bar.
Long tasks show progress and can be cancelled.

**Light and native.** Status bar, tree views and quick picks, no webviews, no dependencies.

## Where others are ahead

- **Serial plotter.** The Arduino IDE 2 and VS Arduino draw live graphs of your serial data. We don't yet.
- **Examples.** Browsing and opening library examples is a click away in the IDE, the Community Edition and VS Arduino.
- **Debugging.** On ARM boards with a debug probe, the IDE 2, VS Arduino and PlatformIO let you step through code.
  For classic AVR boards this doesn't matter much.
- **Platforms.** SoT for Arduino is only tested on Windows so far. Linux and macOS should work, but nobody has
  confirmed it yet.
- **Maturity.** It's a young project with a small user base. The others have been around longer or have more users.

## On the roadmap

1. Open library examples as a new sketch.
2. A simple serial plotter.
3. Testing on Linux.

## How this was checked

- **Features** were taken from each extension's Marketplace page and README, and from the Arduino IDE 2
  documentation.
- **Workspace and project handling** of VS Arduino and ArduinoFlash were checked in their source code on GitHub
  (which folder they use, where board and port are saved).
- **Maintenance** was judged by the latest release and the latest commit.
- Nothing here is a benchmark. If something is wrong or out of date,
  [open an issue](https://github.com/vlrmprjct/vscode-sot-for-arduino/issues) and it will be fixed.

## Links

- [Arduino IDE](https://www.arduino.cc/en/software)
- [Arduino Community Edition](https://marketplace.visualstudio.com/items?itemName=vscode-arduino.vscode-arduino-community)
- [VS Arduino](https://marketplace.visualstudio.com/items?itemName=HiTECH-Corporation.vs-arduino)
- [ArduinoFlash](https://marketplace.visualstudio.com/items?itemName=nahiidislam.arduinoflash)
- [PlatformIO IDE](https://marketplace.visualstudio.com/items?itemName=platformio.platformio-ide)
