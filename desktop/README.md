# Desktop packaging

The Electron shell wraps the same browser app, served from local project files through a private `app://` scheme. Renderer Node integration is disabled; context isolation, sandboxing and web security are enabled. Navigation and the app protocol are limited to local content. Permission and IPC handlers now verify the expected app window and origin; camera video is allowed only for the tools page and microphone, screen capture and other web permissions are denied. Clipboard sanitized writes are retained for existing copy workflows.

Copyright (c) 2026 Faraz Ahammed CM / FRZ Generations — MIT License (see `../LICENSE`, `../NOTICE`).

## Build and test

Requires Node.js 20+ and internet access for the initial npm dependency/Electron download. Node.js 22 is used by the included GitHub Actions workflow.

```sh
npm ci                   # reproducible dependencies from package-lock.json
npm test                 # Electron security and printer-capability regression tests
npm run test:static      # project/catalog/CSP and attribution checks
npm audit --audit-level=high
npm start                # run from source
npm run dist:linux       # .deb -> dist/
npm run dist:win         # NSIS Setup .exe + Portable .exe -> dist/
```

Building Windows installers on Linux needs Wine with 32-bit support (for example, `wine32:i386`) so that the installer's uninstaller and icon can be generated. Building on Windows does not require Wine.

The Debian package declares `cups-client` for the `lp` and `lpoptions` commands used by direct CUPS printing and legacy capability fallback. CUPS still needs a configured printer queue. FRZ does not expose a paper-source/tray selector or send an input-bin override; direct jobs leave source selection to the queue/driver defaults. Use **System print dialog…** or the operating-system driver settings if you need to change that setting outside FRZ.

## Behaviour

- Opening a `.pdf` with the app (or `frz-pdf-express file.pdf`) shows it in the PDF Viewer. Opening another PDF re-uses the window. PDFs opened in the Viewer are stored in the local app profile's IndexedDB for “Recent files” until removed or cleared.
- The installers register the app as a PDF handler but do not force it to be the default.
- Camera permission is requested from the local tools page for the Scan to PDF camera action; microphone and screen-capture access are not granted by the Electron shell.
- The app assets and document processing run locally. Local Viewer history is still retained as described above.
- The print window retains paper-size, media-type and quality controls. It does not include a FRZ paper-source/tray selector. Linux supplements the selected queue's legacy `lpoptions` list with local CUPS IPP data for media types, sizes and quality; direct PDF jobs omit media-source options. On Windows, jobs left at queue defaults use .NET `PrintDocument` without a paper-source/input-bin override; explicit supported paper, media or quality selections stay on the queue-capability-checked `PrintTicket` path. **Driver Properties** opens the Windows driver's own settings window.
- **System print dialog…** prepares the current job and opens the native operating-system print dialog. Use it when a printer or driver does not expose a capability list, or when you need other settings supplied by Windows/CUPS. The dialog can choose a printer independently of the app's printer selector.
- Paper, media and quality options vary by installed printer and driver. Use the native print dialog or Windows Driver Properties for settings exposed only by the operating-system UI. FRZ direct-print requests do not set a tray/source; this means the queue/driver default is requested, not that a particular physical tray has been verified. See [`../PRINTING-SOURCES.md`](../PRINTING-SOURCES.md) for platform references.
- The current Windows installers are unsigned. Windows SmartScreen may warn; add your organisation's code-signing certificate through a reviewed release workflow before distributing under its identity. macOS is not an installer target in the supplied workflow.
- A passing source test or `npm audit` does not certify the packaged application or deployment.

## Install the .deb

```sh
sudo apt install ./frz-pdf-express_1.1.0_amd64.deb
```

In the desktop app, printing goes through its existing printer workflow. The direct CUPS and Windows PrintTicket branches are source-tested but cannot be exercised in this Linux sandbox against a real printer or a Windows driver. Verify the queue-default source behavior, paper size, quality, duplex, driver Properties and the native-dialog fallback on each target OS and representative printer before deployment.
