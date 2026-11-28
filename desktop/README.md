# Bifrost Desktop

Windows Dynamic Island overlay and phone bridge built with **Tauri 2**, **React 18**, **TypeScript**, **Tailwind CSS**, and **Motion**.

## Layout

- `src/` — Pill overlay UI, module views (Media, Timer, Notifications, Volume, Clipboard, File Shelf, Mirror, Settings), and hooks.
- `src-tauri/` — Rust Tauri backend integrating `nectarlink-core`, Windows SMTC media controls, Win32 clipboard/window hooks, and overlay positioning.
- `public/` — Static PNG logos (`bifrost-192.png`, `bifrost-512.png`) and bundled fonts.

## Scripts

```sh
npm install
npm run dev          # Start Vite frontend dev server
npm run build        # Run tsc && vite build
npm run tauri dev    # Launch full Tauri desktop app
npm run tauri build  # Produce Windows installers/executable
```

## License

Licensed under the [MIT License](LICENSE), adapted from PILLAR (`warpirate/pillar-dynamic-island-for-windows`).
