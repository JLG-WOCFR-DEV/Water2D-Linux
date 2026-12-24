/**
 * WCAG 2.3.1: a flash is a pair of opposite changes of 0.1 or more in relative luminance, the darker end under 0.8. No
 * more than three in any second where they cover together a quarter of a 341 x 256 px field (at 1024 x 768).
 */

/** The opposite changes of one place, from its luminance picture after picture: +1 brighter, -1 darker, 0 none. */
export function luminanceTurns(values) {
  let low = values[0],
    high = values[0],
    direction = 0;
  return values.map((value) => {
    low = Math.min(low, value);
    high = Math.max(high, value);
    if (direction <= 0 && value - low >= 0.1 && low < 0.8) {
      direction = 1;
      high = value;
      return 1;
    }
    if (direction >= 0 && high - value >= 0.1 && value < 0.8) {
      direction = -1;
      low = value;
      return -1;
    }
    return 0;
  });
}

/**
 * The most flashes in any second over a quarter of any field. `cells` hold the luminances of `cellPixels` squares, row
 * by row; `field` is the norm's, or the whole screen; the places of a field flash together when they change the same way within a twentieth of a second.
 */
export function flashesPerSecond(
  cells,
  columns,
  { cellPixels = 40, picturesPerSecond = 60, field = [341, 256] } = {},
) {
  const turns = cells.map(luminanceTurns),
    rows = cells.length / columns,
    pictures = cells[0].length,
    wide = Math.min(columns, Math.ceil(field[0] / cellPixels)),
    tall = Math.min(rows, Math.ceil(field[1] / cellPixels)),
    enough = (0.25 * field[0] * field[1]) / cellPixels ** 2,
    together = Math.round(picturesPerSecond / 20);
  let most = 0;
  for (let top = 0; top + tall <= rows; top++)
    for (let left = 0; left + wide <= columns; left++) {
      const up = new Uint32Array(pictures),
        down = new Uint32Array(pictures);
      for (let y = top; y < top + tall; y++)
        for (let x = left; x < left + wide; x++)
          turns[y * columns + x].forEach((turn, at) => {
            if (turn > 0) up[at]++;
            else if (turn < 0) down[at]++;
          });
      const recent = (list, at) =>
        list.slice(Math.max(0, at - together + 1), at + 1).reduce((a, b) => a + b, 0);
      const changes = [];
      let last = 0;
      for (let at = 0; at < pictures; at++)
        for (const [list, sign] of [
          [up, 1],
          [down, -1],
        ])
          if (sign !== last && recent(list, at) >= enough) {
            changes.push(at);
            last = sign;
          }
      for (const from of changes)
        most = Math.max(most, changes.filter((at) => at >= from && at < from + picturesPerSecond).length / 2);
    }
  return most;
}
