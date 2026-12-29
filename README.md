# OrbitTroupe Agent

The Android client for OrbitTroupe fleet operators. The planned hosted service runs agents on OrbitTroupe-owned computers connected to OrbitTroupe-owned phones. Customers use a browser and need no local install or phone. Inspect, build and compare the agent without access to the dashboard, API or a private npm registry. This preview works with the local OrbitTroupe server only. It does not connect to a hosted service.

## Build and verify

Use Node 22.14 or later and pnpm 10.28.2. Run from the repository root.

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
shasum -a 256 -c SHA256SUMS
shasum -a 256 "$HOME/Library/Application Support/OrbitTroupe/runtime/agent.cjs"
```

Compare the installed agent digest to SHA256SUMS for the matching revision. This covers the agent bundle alone. The local development package also installs a separate proprietary simulator and web app. Neither is part of the public agent. The installer and login job definitions for that package are included in scripts/mac for inspection. Building or testing the agent does not install jobs.

The reference artifact was built with esbuild 0.28.2 and Zod 4.6.7 from an offline cache. The digest was compared to an independent build of this source. A full clean pnpm install and a frozen lockfile are still pending. Different compiler or dependency versions may affect the digest.

## Local operation

The Mac needs ADB on PATH and an explicitly authorized USB device. Native viewing needs scrcpy. Browser viewing optionally uses FFmpeg. The existing simulator starts its own agent at login. Do not launch a second copy. For development with a separately running local server, launch the absolute path to dist/agent.cjs with Node from the server's working directory. Only one paired agent is accepted.

The agent initiates a WebSocket connection to 127.0.0.1:47322/agent and reads the owner's .cache/agent.key in that working directory. It waits for a server proof before starting ADB. Keep the key private. Never paste keys, screenshots or device identifiers into issues.

## Audit guide

- apps/device-agent/src/link.ts handles the outbound connection, mutual authentication and retries. No inbound port, cloud endpoint, analytics SDK or auto-updater.
- packages/shared/src defines the local protocol and authentication helpers. The API shares the current user's trust boundary. The agent trusts that paired server to authorize operator actions.
- packages/device-core/src/index.ts lists the exact ADB probes and scrcpy arguments. The agent reports device identity, health, USB availability and the presence of four supported social apps. It filters the package inventory locally.
- packages/device-core/src/screen.ts streams Android display frames over stdout, with optional local H.264 decoding and PNG fallback. No audio, clipboard synchronization, password collection or video files in browser mode. Visible screen content can be sensitive. Only open a mirror in a trusted workspace.
- apps/device-agent/src/screens.ts ties a session to the observed ADB transport. Manual controls are limited to normalized taps, swipes, Back, Home and Recents. There is no general shell or text-entry endpoint. The UI starts in view-only mode. The paired server enforces session routing and gesture validation. UI consent is not an independent OS-level permission.
- Native scrcpy is a separate program with its own input behavior. The browser-specific restrictions do not govern manually opened third-party programs.

## Scope

Android first. iPhone support, remote enrollment and WebRTC are future work. Report issues with synthetic reproduction steps. Do not use this project for artificial engagement or evasion of platform safeguards.

## License

OrbitTroupe Agent is free software licensed under the [GNU General Public License, version 3 only](LICENSE) (SPDX identifier `GPL-3.0-only`). This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY. See the license for the full terms. Third-party dependencies retain their respective licenses.
