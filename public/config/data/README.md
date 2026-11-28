# Example data

`world.geojson` is derived from [Natural Earth](https://www.naturalearthdata.com/) version 5.1.2, which is in the
public domain. It combines three 1:110m datasets:

- **Populated places**: national capitals (`category: "capital"`) and other large cities (`category: "city"`),
  with the country, the largest population estimate and a link to Wikidata.
- **Geographic lines**: the Equator, tropics and polar circles (`category: "circle-of-latitude"`) and the
  International Date Line (`category: "date-line"`).
- **Lakes**: the largest lakes (`category: "lake"`).

Only the properties used by the example are kept, coordinates are rounded to four decimal places, and multi-part
lines are split into single lines.
