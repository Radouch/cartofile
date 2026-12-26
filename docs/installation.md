# Installation

CartoFile is a folder of static files: HTML, JavaScript, CSS, JSON and images. Any web server that can serve
files can host it. You do not need a database, PHP, Node.js or root access on the server.

## Install a release on your web hosting

1. Open the [latest release](https://github.com/Radouch/cartofile/releases/latest) and download
   `cartofile-<version>.zip`.
2. Unpack the archive. It contains one folder, `cartofile`:

   ```text
   cartofile/
     index.html          full-page example map
     embedded.html       example with two maps inside a page
     assets/             the application (cartofile.js, cartofile-api.js, cartofile.css and other files)
     config/             the example configuration and data
     schemas/            JSON Schemas for the configuration files
   ```

3. Upload the `cartofile` folder to your hosting with FTP, SFTP or your host's file manager. You may rename the
   folder or put its contents directly in the web root.
4. Open the folder's address in a browser, for example `https://your-site.example/cartofile/`. You should see the
   example world map.
5. Make the map your own by editing the files in `config/`. The [usage guide](usage.md) explains how.

To upgrade, back up your installation and update the application assets and schemas from the new archive. Keep
your own configuration, data, HTML, styles and media, and compare them with the updated examples before
overwriting any files. Read the release notes first for configuration-format changes.

Upload the entire `assets/` folder from the same build. Host pages can keep linking to `assets/cartofile.js`
for automatic HTML setup or [importing `createMap` from `assets/cartofile-api.js`](usage.md#from-javascript)
for JavaScript setup. Both modules load additional files whose names can change with each build.
If you use versioned folders, update the version in the URL when you upgrade.

The published 0.7.0 release and earlier releases lack `cartofile-api.js`. If your page imports a generated
file such as `createMap-<hash>.js`, switch to the named `createMap` import once you install a build that
includes `cartofile-api.js`. Existing HTML embeds need no changes.

### Upgrade to 0.7.0

Existing configurations keep working, and the presentation profile stays at schema v3. Two things to know:

- The icon of the example map moved from `assets/feature-symbols/capital.svg` to `config/features/symbols/capital.svg`.
  If your feature definition still uses the old path, keep that file or change the path.
- The grid of meridians and parallels is a new option. To offer it, add `"graticule": true` to `widgets` in your
  profile. See [the grid settings](configuration.md#grid-of-meridians-and-parallels).

### Upgrade from 0.2.0

Version 0.3.0 still uses presentation profile schema v3. Existing 0.2.0 profiles do not need migration.
To share the current map view from a custom standalone page, add the optional `data-map-sync-url` attribute
to its map element. See [sharing a view](usage.md#share-the-current-view-from-the-address-bar).

### Things to check on the server

- **Open the map over `http://` or `https://`.** Browsers do not let a page opened directly from disk
  (`file://`) load its configuration files.
- **JSON and GeoJSON files must be downloadable.** Most hosts serve them without any setting. If the map reports
  that a file could not be loaded, check that the address in the error opens in your browser.
- **Embedding from another website needs CORS.** If a page on one domain loads CartoFile or its configuration from
  another domain, the server with CartoFile must allow it. See
  [Embedding on another website](usage.md#embedding-on-another-website).

## Try it on your computer

To look at a release before uploading it, serve the unpacked folder with any local web server, for example:

```bash
cd cartofile
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

## Build from source

Use [Node.js](https://nodejs.org/) 24 LTS (24.15.0 or later in the 24.x line), as in CI, and Git.

```bash
git clone https://github.com/Radouch/cartofile.git
cd cartofile
npm ci
npm run build
```

`npm run build` validates the checked-in configuration, checks the TypeScript code and writes the static site to
`dist/`. Upload the contents of `dist/` the same way as a release. `npm run preview` serves `dist/` locally.

During development, `npm run dev` starts a server that reloads the page when you change the code or the
configuration in `public/config/`.

## Publish on GitHub Pages

A fork of this repository can publish its own map on GitHub Pages:

1. In the repository settings, open **Pages** and set **Source** to **GitHub Actions**.
2. Change the configuration in `public/config/` and commit it.
3. Push a version tag such as `v1.0.0`, or run the **Release** workflow by hand from the **Actions** tab.

The workflow runs the tests, builds the site, publishes it on GitHub Pages and, for a tag, attaches the release
zip to a GitHub release.
