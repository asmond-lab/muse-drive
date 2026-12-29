# Muse Drive space

This folder is the source of the **Muse Drive space** — the personal file
drive that lives inside Muse. It is open source under the MIT license, the
same license as the rest of this repository (see `../LICENSE`).

The Windows app in this repository connects to this space with your
signed-in Muse session, so the files you see in the app are the files in
your space.

## Install the space in your Muse

1. Download this repository (Code → Download ZIP) or clone it.
2. Give the `space/` folder to your Muse and ask it to create a space
   named **Muse Drive** (slug `muse-drive`) from this source, as-is.
3. When the space is ready, open it once to check your drive loads.
4. In the Windows app, open Settings and press Connect under Muse Drive,
   sign in, and open Muse Drive once from the space list. The app connects
   automatically.

Google Drive inside the space needs Google Drive connected in Muse
(connectors). Without it, the Muse Drive part still works on its own.

## What's inside

- `client/` — the React screen: sidebar, command bar, search, previews,
  drag selection, shortcuts, trash, and the Google Drive view.
- `server/src/actions.ts` — the space actions the screen and the Windows
  app call (list, upload, download, rename, move, trash, delete, and the
  Google Drive actions).
- `server/src/schema.ts` and `drizzle/` — the file/folder tables and
  migrations.
- `space.json` — space name, slug, and runtime.

`@hatch/space-sdk` and `lucide-react` are provided by the Muse space
runtime when your Muse builds the space; they are not vendored here.

## License

MIT. See `../LICENSE`.
