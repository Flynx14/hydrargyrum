# Hydrargyrum

A Windows desktop app with seven tools, each shown as a figure of liquid mercury. *Hydrargyrum* is the Latin name for mercury. Everything runs on your own PC: photos, videos and recordings are not uploaded.

![The gallery with all seven tools](docs/gallery.png)

## Tools

| Tool | What it does |
|---|---|
| **Dice** | Listens to a die being shaken in a cup, rebuilds its flight in 3D and guesses the hidden number |
| **Eye-Tracking** | Finds faces in a video and draws an estimated line of sight |
| **Photospotting** | Estimates the country of a photo or video, and sometimes the city or a well-known landmark |
| **Voice** | Changes how a recording sounds: Giant, Mouse, Robot, Walkie-talkie or Bunker |
| **Vault** | Locks notes away with a password (scrypt and AES-256-GCM) |
| **Hidden Text** | Hides password-protected text inside a picture |
| **Enigma** | Simulates the Enigma I cipher machine |

![The Enigma tool](docs/enigma.png)

## What it cannot do

- **Dice is a guess.** The sound reveals when the die hits the cup, but not which side lands on top.
- **Eye-Tracking is an estimate.** It works best with large, sharp faces seen from the front.
- **Photospotting is often wrong.** In a test with 214 photos, the right country came first in 52% of cases. It never gives street addresses, on purpose.
- **Enigma is not secure.** The real machine was cracked in the Second World War.
- **A forgotten vault password cannot be recovered.**

Use the app only for lawful purposes and only with material you are allowed to use. Do not use it to find, follow or harass anyone. The full terms of use appear when you first start the app.

## Build it yourself

You need [Node.js](https://nodejs.org) and about 2 GB of free disk space. The image model is part of this repository, so cloning downloads more than 300 MB.

```sh
npm ci
npm test
npm start        # run the app
npm run dist     # build release/Hydrargyrum.exe
```

The finished `Hydrargyrum.exe` is about 350 MB and needs no installation. It unpacks itself every time it starts, which can take around 25 seconds. It is not code-signed, so Windows may show a warning.

## Project layout

- `src/main.js`: window, file access and vault storage
- `src/renderer/`: interface, with one file per tool in `tools/`
- `assets/geo/`: image model, split into parts, with checksums in `SHA256SUMS`
- `assets/ocr/`: text recognition for signs
- `test/`: automated tests

## Licence

The code of Hydrargyrum is available under the [MIT License](LICENSE). Bundled models, map data and libraries keep their own licences, listed in [THIRD_PARTY.txt](THIRD_PARTY.txt).
