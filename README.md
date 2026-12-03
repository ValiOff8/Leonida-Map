# Leonida-Map

Leonida-Map is an interactive map of the fictional state of Leonida.

## What the app can do

- Explore 6,689 locations across 48 categories. Search by name, area, or category, filter map layers, and view area boundaries.
- Switch between overview and detail maps in day or night mode.
- Mark collectibles as found, track your progress, and show only uncollected items.
- Add personal pins with notes, then edit, move, or delete them.
- Save progress, pins, and the map view in your browser. Export or restore a JSON backup, including version 1 backups from the Windows desktop app.

## Screenshots

![Leonida map in night mode with the map layers sidebar](docs/screenshots/map-overview.png)

![Stunt jump search results and a selected location in the daytime detail map](docs/screenshots/map-search.png)

## How to host

With Node.js 20 or later, build the app from the repository root.

```sh
npm ci
npm run build
```

Publish the contents of `dist/` to any static web host. The app runs entirely in the browser. On HTTPS or localhost, it works offline after the first successful load.

To preview the build locally, run `npm start` and open `http://127.0.0.1:4173/`.

---

Map data comes from Open GTA 6 Map by fbritoferreira and contributors, revision `77cd5024140f8ff857363998a210750191d9c777`, under CC BY 4.0. Leonida-Map adds custom rendering, merged catalog lists, English category labels, computed label placement, and estimated area boundaries. [Open GTA 6 Map](https://github.com/fbritoferreira/gta6) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Leaflet is bundled under the BSD 2-Clause license. [Leaflet](https://leafletjs.com/)
