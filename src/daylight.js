// Daylight check for the estimated finish (issue #19). Sun times are computed in the browser
// (NOAA solar position formulas, accurate to about a minute), so no network is needed.

const RAD = Math.PI / 180;
export const SUNSET_ALT = -0.833; // sun's centre at sunset/sunrise (refraction + sun radius)
export const CIVIL_ALT = -6; // end of civil twilight: too dark to walk without a light
export const MARGIN_GREEN_H = 1; // finish at least this long before sunset is green

// Julian day for a Date
const julian = (date) => date.getTime() / 86400000 + 2440587.5;

// Solar declination (rad) and equation of time (minutes) for Julian day jd
function solar(jd) {
  const t = (jd - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) + Math.sin(3 * m * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eot = 4 / RAD * (y * Math.sin(2 * l0 * RAD) - 2 * e * Math.sin(m * RAD)
    + 4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD)
    - 0.5 * y * y * Math.sin(4 * l0 * RAD) - 1.25 * e * e * Math.sin(2 * m * RAD));
  return { decl, eot };
}

// Time when the sun crosses `altitude` (degrees) on the UTC day around `date`, at lat/lon.
// rising = true for morning, false for evening. Returns a Date, or null if it never crosses.
function crossing(date, lat, lon, altitude, rising) {
  const day0 = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  // Start from local solar noon; iterate twice for accuracy
  let minutes = 720 - 4 * lon;
  for (let k = 0; k < 3; k++) {
    const { decl, eot } = solar(julian(new Date(day0 + minutes * 60000)));
    const cosH = (Math.sin(altitude * RAD) - Math.sin(lat * RAD) * Math.sin(decl)) / (Math.cos(lat * RAD) * Math.cos(decl));
    if (cosH > 1 || cosH < -1) return null;
    const h = Math.acos(cosH) / RAD;
    minutes = 720 - 4 * (lon + (rising ? h : -h)) - eot;
  }
  return new Date(day0 + minutes * 60000);
}

// Sun times for the calendar day of `localDate` (the hiker's day) at lat/lon.
// The UTC day is chosen from the trail's solar noon so it matches the local day anywhere.
export function sunTimes(localDate, lat, lon) {
  const noonUtc = new Date(Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate(), 12) - (lon / 15) * 3600000);
  return {
    sunrise: crossing(noonUtc, lat, lon, SUNSET_ALT, true),
    sunset: crossing(noonUtc, lat, lon, SUNSET_ALT, false),
    dusk: crossing(noonUtc, lat, lon, CIVIL_ALT, false),
  };
}

// Daylight check for one hiking day.
// start, finish: Dates; hours: hiking hours that day; lat/lon: where the day ends.
// level: 'green' (finish >= 1 h before sunset), 'amber' (less than 1 h, or after sunset but before
// the end of civil twilight), 'red' (after civil twilight), 'none' (no sunset: polar day or night).
// latestStart: latest start that still finishes by sunset (same day).
export function daylightCheck(start, finish, hours, lat, lon) {
  const { sunrise, sunset, dusk } = sunTimes(start, lat, lon);
  if (!sunset) return { level: 'none', sunrise, sunset, dusk };
  const marginH = (sunset.getTime() - finish.getTime()) / 3600000;
  let level;
  if (marginH >= MARGIN_GREEN_H) level = 'green';
  else if (dusk ? finish.getTime() <= dusk.getTime() : marginH >= 0) level = 'amber';
  else level = 'red';
  const latestStart = new Date(sunset.getTime() - hours * 3600000);
  const startsInDark = sunrise ? start.getTime() < sunrise.getTime() : false;
  return { level, sunrise, sunset, dusk, marginH, latestStart, startsInDark };
}
