// Daylight check for the estimated finish (issue #19). Sun times are computed in the browser
// (NOAA solar position formulas, accurate to about a minute), so no network is needed.

import { trailProfile, buildLegs } from './weather.js';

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

// Where the sun stands: { altitude, azimuth } in degrees, azimuth clockwise from north. The altitude is as seen, so with
// the bending of the light by the air, which lifts a low sun by up to half a degree.
export function sunPosition(date, lat, lon) {
  const { decl, eot } = solar(julian(date));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const h = ((minutes + eot) / 4 + lon - 180) * RAD; // hour angle
  const phi = lat * RAD;
  const real = Math.asin(Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(h)) / RAD;
  const lift = real < SUNSET_ALT ? 0 : 1.02 / Math.tan((real + 10.3 / (real + 5.11)) * RAD) / 60;
  const azimuth = Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / RAD + 180;
  return { altitude: real + lift, azimuth };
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
// level: 'green' (finish >= greenH before sunset, default 1 h), 'amber' (less than 1 h, or after sunset but before
// the end of civil twilight), 'red' (after civil twilight), 'none' (no sunset: polar day or night).
// latestStart: latest start that still finishes by sunset (same day).
export function daylightCheck(start, finish, hours, lat, lon, greenH = MARGIN_GREEN_H) {
  const { sunrise, sunset, dusk } = sunTimes(start, lat, lon);
  if (!sunset) return { level: 'none', sunrise, sunset, dusk };
  const marginH = (sunset.getTime() - finish.getTime()) / 3600000;
  let level;
  if (marginH >= greenH - 1 / 120) level = 'green';
  else if (dusk ? finish.getTime() <= dusk.getTime() : marginH >= 0) level = 'amber';
  else level = 'red';
  const latestStart = new Date(sunset.getTime() - hours * 3600000);
  const startsInDark = sunrise ? start.getTime() < sunrise.getTime() : false;
  return { level, sunrise, sunset, dusk, marginH, latestStart, startsInDark };
}

export const STOP_BEFORE_SUNSET_MIN_DEFAULT = 30;
export const MORNING_START_DEFAULT = '08:00'; // or 'sunrise'
export const MAX_PLAN_DAYS = 30;
// Plan by max hiking hours or max km per day (#29): defaults and input ranges
export const MAX_DAY_HOURS_DEFAULT = 8;
export const MAX_DAY_HOURS_MIN = 1;
export const MAX_DAY_HOURS_MAX = 24;
export const MAX_DAY_KM_DEFAULT = 25;
export const MAX_DAY_KM_MIN = 1;
export const MAX_DAY_KM_MAX = 500;
const MIN_DAY_HOURS = 0.25;
const FINISH_SLACK_H = 1 / 6; // up to 10 minutes past the stop time to finish the trail // a first day shorter than this is skipped: hiking starts the next morning

// Plan hiking days by daylight: hike from the start until `stopBeforeSunsetMin` before sunset, then go on
// each next morning at `morning` ('sunrise' at that day's start point, or a fixed "HH:MM"), until the trail is done.
// endsKm (optional): typed end km per day (null = by daylight).
// maxHours / maxKm (optional, #29): also stop once the day reaches this much hiking time (breaks included) or distance.
// Daylight always wins: a day never goes past the stop time before sunset.
// Returns { legs (same shape as splitDays), startMoved (day 1 had no time left), tooLong (more than MAX_PLAN_DAYS) }.
export function planDaylightDays(points, totalHours, start, timeAt, { stopBeforeSunsetMin = STOP_BEFORE_SUNSET_MIN_DEFAULT, morning = MORNING_START_DEFAULT, endsKm = [], maxHours = null, maxKm = null } = {}) {
  if (!points?.length || !start || !(totalHours >= 0)) return { legs: [], startMoved: false, tooLong: false };
  const profile = trailProfile(points, totalHours, timeAt);
  const last = points.length - 1;
  const atSunrise = !morning || morning === 'sunrise';
  const [mh, mm] = atSunrise ? [7, 0] : morning.split(':').map(Number);
  const bounds = [0];
  const starts = [];
  let done = 0; // planned hours already walked
  let startMoved = false;
  for (let k = 0; k <= MAX_PLAN_DAYS * 2 && done < totalHours - 1e-6 && starts.length < MAX_PLAN_DAYS; k++) {
    let dayStart = k === 0 ? new Date(start) : new Date(start.getFullYear(), start.getMonth(), start.getDate() + k, mh || 0, mm || 0);
    if (k > 0 && atSunrise) {
      const here = points[profile.indexAtHours(done)];
      const { sunrise } = sunTimes(dayStart, here.lat, here.lon);
      if (sunrise) dayStart = new Date(Math.ceil(sunrise.getTime() / 60000) * 60000);
    }
    // Stop time: sunset at the end of today's leg minus the buffer (two passes: guess the end point, then refine)
    let available = 12;
    let p = points[profile.indexAtHours(done)];
    for (let pass = 0; pass < 2; pass++) {
      const { sunset } = sunTimes(dayStart, p.lat, p.lon);
      available = sunset ? (sunset.getTime() - stopBeforeSunsetMin * 60000 - dayStart.getTime()) / 3600000 : 12;
      p = points[profile.indexAtHours(Math.min(totalHours, done + Math.max(0, available)))];
    }
    // A day end the user typed (km) wins over the daylight stop
    const typedKm = endsKm?.[starts.length];
    if (Number.isFinite(typedKm)) {
      const i = points.findIndex((q) => q.distance >= typedKm);
      const end = Math.max(bounds[bounds.length - 1], i < 0 ? last : i);
      starts.push(dayStart);
      bounds.push(end);
      done = profile.t[end];
      continue;
    }
    if (available < MIN_DAY_HOURS) {
      if (starts.length === 0) startMoved = true;
      continue;
    }
    // Today's limit: daylight, and the max hours or max km per day when planning by those
    let limit = done + available;
    if (maxHours > 0) limit = Math.min(limit, done + maxHours);
    if (maxKm > 0) {
      const fromKm = points[bounds[bounds.length - 1]].distance;
      const i = points.findIndex((q) => q.distance > fromKm + maxKm + 1e-9);
      // The last point within maxKm (at least one point further, so every day moves on)
      const kmEnd = i < 0 ? last : Math.max(bounds[bounds.length - 1] + 1, i - 1);
      limit = Math.min(limit, profile.t[kmEnd]);
    }
    // Less than FINISH_SLACK_H left after today: walk on and finish today instead of a tiny extra day
    // (with a max per day only while daylight still allows it)
    const finishToday = totalHours - limit < FINISH_SLACK_H
      && (!(maxHours > 0 || maxKm > 0) || totalHours <= done + available + 1e-9);
    const target = finishToday ? totalHours : limit;
    const end = target >= totalHours - 1e-6 ? last : Math.max(bounds[bounds.length - 1], profile.indexAtHours(target));
    starts.push(dayStart);
    bounds.push(end);
    done = profile.t[end];
  }
  const tooLong = done < totalHours - 1e-6;
  if (tooLong && bounds[bounds.length - 1] !== last) bounds[bounds.length - 1] = last;
  return { legs: buildLegs(points, profile, bounds, starts), startMoved, tooLong };
}
