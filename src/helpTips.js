// The help tooltips: what they say, in the order in which the app is used, and which ones the person has closed.
// HelpTips.jsx shows the first one that is not closed and whose element is on the screen.

// A tip: [id, title, text, { at, when }]. The element it explains carries data-help="<id>", unless `at` gives another
// selector. when(screen): only then, with screen = { tile, has, comparing, touch, byItself }: the open panel, whether
// there is a route, whether routes are being compared, and whether the device has no mouse; byItself: see below. Never reuse the id of a removed tip: closed ones stay closed by id.
// Few at first (Ingo): the start screen, then the basics once there is a route. All others wait until the person opens
// their panel; those of the map and the profile, until no panel is open. byItself: the app opened the panel, not the person.
const hasRoute = (x) => x.has;
const firstResults = (x) => x.has && x.tile !== 'route';
const plansAgain = (x) => x.has && x.tile === 'plans';
const mapOnly = (x) => x.has && x.tile === null;
const byHand = (x) => !x.byItself;
const GROUPS = [
  ['Basics', [
    ['results', 'Your results', 'Route, time, days, climbs, weather and water. Press one for the details and settings, and again to close it. An orange dot means: look here.', { when: firstResults }],
    ['map-edit', 'Change the route', 'Press the pencil first, then tap the map or drag the line. It is green while you edit. Otherwise a tap on the map changes nothing.', { when: firstResults }],
    ['bar-save', 'Save this plan', 'Filled: the plan is in Saved. Empty: only in Recent, where newer plans push it out. With a check mark, it also works offline.', { when: firstResults }],
    ['bar-ontrail', 'On trail', 'Press this when you start walking. It follows your position and compares it with the plan.', { when: firstResults }],
    ['bar-plans', 'Plans', 'Brings you back to your plans at any time.', { when: firstResults }],
  ]],
  ['Plans', [
    ['plan-new', 'Plan a new hike', 'Let the app find a route for you: a loop, from A to B, or out and back. You choose the start on the map.'],
    ['plan-file', 'Open a file', 'Do you already have a route? Open its GPX or FIT file. A recorded hike also shows how your plan compares with what you walked.'],
    ['plan-elsewhere', 'Plans on another device', 'Bring the plans from your phone or computer here, by pairing the two devices or with a backup file.'],
    ['bar-menu', 'Menu', 'Share, offline use, your data, dark mode, and the switch for these help tooltips.'],
    ['list-Saved', 'Saved', 'Your favourites. A saved plan stays here until you delete it.'],
    ['list-Recent', 'Recent', 'Every route you open or plan is added here by itself. New ones push out the oldest, so save the ones you want to keep.'],
    ['plan-open', 'Open a plan', 'Press the name to open the plan with all its settings.'],
    ['plan-tick', 'Tick to compare', 'Tick two or three plans, then press Compare at the top to see them side by side.'],
    ['plan-keep', 'Bookmark', 'Moves a plan to Saved. Press it again to move the plan back to Recent.'],
    ['plan-delete', 'Delete', 'Removes the plan. A deleted saved plan can be restored for 30 days with “Your data” in the menu.'],
    ['plan-offline', 'Available offline', 'Stores the map, paths, weather and water points of this plan on this device, so you can use it and change the route without internet.'],
  ]],
  ['Route', [
    ['tab-find', 'Find', 'Describe the hike you want here, and the app looks for routes.', { at: '#tab-find' }],
    ['find-place', 'Find a place', 'Type a town, spring or mountain to move the map there.'],
    ['find-type', 'Type of route', 'Loop: back to the start another way. A to B: from one place to another. Out and back: the same way twice.'],
    ['find-points', 'Points on the map', 'Choose what your next tap on the map sets: the start, or a waypoint that the route must pass.'],
    ['find-within', 'Start of the route', 'Let the app look for a better start near your pin, for example one with a car park.', { at: '#planWithin' }],
    ['find-km', 'Maximum length', 'Slide to set a limit, or press the number to type it. Without one, the route is as long as it needs to be.', { at: '#planKm' }],
    ['find-up', 'Maximum ascent', 'How many metres you want to climb in total at most.', { at: '#planUp' }],
    ['find-wild', 'Wild route', 'Slide to the right to keep away from towns, then also from main roads, industry and power lines. Each route shows how quiet it is.'],
    ['find-detour', 'Accepted detour', 'How much longer a route may become to keep away from those places.'],
    ['find-paths', 'Roads, paths and difficulty', 'Open this to avoid roads, to prefer footpaths or dirt tracks, and to set how difficult the trail may be.'],
    ['find-back', 'Time limit', 'When you want to be back. The route is then made to fit your own walking pace, breaks included.', { at: '#planBack' }],
    ['find-order', 'Order of the waypoints', 'Pass them by their numbers, or let the app find the best round.', { at: '#planOrder' }],
    ['find-go', 'Find routes', 'Starts the search. You get up to three routes to choose from.'],
    ['tab-routes', 'The routes', 'The routes found, or the trail you opened, with their length, ascent and time.', { at: '#tab-routes:not(:disabled)' }],
    ['route-card', 'A route', 'Press a route to choose it. The map and all results then show that one.'],
    ['route-towns', 'Towns on this route', 'For each town: how far the route runs through it, and how much longer the way around is. “Go around” changes the route there.'],
    ['route-turn', 'Reverse', 'Walk the route the other way round. Climbs become descents, and the times change.'],
    ['route-save', 'Save for later', 'Puts this route in Saved under Plans.'],
    ['route-remove', 'Remove', 'Takes a route away that you do not want. “Undo” brings it back.'],
    ['route-keep', 'Continue with this one', 'Keeps this route and removes all others.'],
    ['route-tick', 'Compare', 'Tick two or three routes, then press Compare at the top.'],
    ['route-name', 'Name', 'Give the route your own name. You will find it under this name in Plans.', { at: '#planName' }],
  ]],
  ['Time and start', [
    ['time-start', 'Start date and time', 'When you set off. Finish time, weather, daylight and water all follow from it.', { at: '#startDate' }],
    ['time-from', 'Where the hike starts', 'Start at the beginning of the trail, or from where you are now.'],
    ['Duration', 'Duration', 'How long the hike takes: time moving and time for breaks. The arrow beside a title folds a section.'],
    ['Speed, breaks and pack', 'Speed, breaks and pack', 'Open this to set your own walking speed, breaks and the weight of your pack. Better values give better times.'],
    ['Parameter set', 'Parameter set', 'Keep several sets of settings, for example one for day hikes and one with a full pack.'],
    ['Planned vs Actual', 'Planned vs Actual', 'Your recorded hike beside the plan. With it you can adjust your speed for the next plan.'],
  ].map(([id, title, text, more]) => [id, title, text, { ...more, when: byHand }])],
  ['Days', [
    ['How long is a day?', 'How long is a day?', 'Split a long trail into days by distance, by hiking hours, or by daylight.'],
    ['Day by Day Plan', 'Day by day', 'Every day with its distance, times, weather and water. Press a day to see it on the map, or type the km where it shall end.'],
  ]],
  ['Climbs and difficulty', [
    ['Trail Difficulty', 'Trail difficulty', 'Easy, moderate or hard, worked out from distance and ascent together.'],
    ['Key Climbs and Descents', 'Climbs and descents', 'The biggest ones of each day. C is a climb, D a descent. Press one to see it on the map.'],
    ['Climb Data', 'Climb data', 'Slopes and heights of the whole trail.'],
    ['Trail', 'Trail', 'The trail at a glance: countries, distance, days, start and finish.'],
  ]],
  ['Weather', [
    ['Heat & Sun', 'Heat and sun', 'Warns when a climb falls in the hot hours, and suggests a better start time.'],
    ['Weather Forecast', 'Weather forecast', 'The weather for the hours you are walking. For dates too far ahead you see what is typical for the season.'],
    ['Weather of the day', 'Weather of the day', 'The chosen day in detail, hour by hour.'],
  ]],
  ['Water and resupply', [
    ['Water Needed', 'Water needed', 'How much one person needs for the hike, by time, temperature and ascent.'],
    ['Water per Day', 'Water per day', 'What to carry each day, and the places to refill.'],
    ['Water settings', 'Water settings', 'Open this if you drink more or less than average.'],
    ['Water Points Along the Trail', 'Water points', 'Springs, taps and other places with water. Tick what you want to see. Always check locally that they work.'],
    ['Resupply Along the Trail', 'Resupply', 'Shops, cafés, fuel stations and villages near the trail, with opening hours where known.'],
  ]],
  ['On trail', [
    ['On trail', 'On trail', 'While you walk: your position, whether you are ahead of the plan, how far it is to the end of the day, and the next water.'],
    ['trail-ready', 'Get ready for no signal', 'Do this at home: it lists what to store on your phone before you go.'],
  ]],
  ['Compare', [
    ['compare-second', 'Choose the second route', 'Open a file or take one of your plans, to compare it with the route you have open.', { at: '[data-help="compare-second"]' }],
    ['compare-pick', 'Routes to compare', 'Choose which routes stand side by side. Each has its own letter and colour.'],
    ['compare-remove', 'Remove', 'Takes this route out of the comparison and off the map. “Undo” brings it back.'],
    ['compare-keys', 'What matters to you', 'Choose what counts for you, such as less ascent or more water. The answer above then follows your choice.'],
    ['Side by Side', 'Side by side', 'All numbers of the routes next to each other.'],
    ['Map, Profile and Ghost Race', 'Ghost race', 'Play it to see hikers walk all routes at the same time.'],
    ['Best of Both Route', 'Best of both', 'Where the routes cross, take the better part of each and make a new route of them.'],
    ['Steepness', 'Steepness', 'How much of each route is flat, steep or very steep.'],
    ['Days Side by Side', 'Days side by side', 'The hiking days of each route next to each other.'],
    ['compare-keep', 'Continue with one', 'Made up your mind? Keeps that route and removes the others.'],
    ['compare-pdf', 'Share as PDF', 'A page with all routes and a page for each one, for hikers who do not use this app. You can add a comment.'],
    ['compare-back', 'Back to the map', 'Closes the comparison. Your plans stay as they are.'],
  ].map(([id, title, text, more]) => [id, title, text, { ...more, when: (x) => x.comparing }])],
  ['Top bar', [
    ['bar-name', 'Name of the plan', 'The plan that is open now. Press it to see its route.', { when: plansAgain }],
    ['bar-compare', 'Compare', 'Puts two or three routes side by side. It turns green once you have ticked them: then press it.', { when: plansAgain }],
  ]],
  ['Changing the route', [
    ['map-done', 'Done', 'Ends changing the route, so that a tap on the map cannot move it by mistake.', { when: hasRoute }],
    ['map-undo', 'Undo', 'Takes back your last change. The other arrow brings the change back.', { when: hasRoute }],
    ['map-draw', 'Draw a line', 'For places where the map has no path: draw the way yourself, with a finger or the mouse.', { when: hasRoute }],
    ['map-clear', 'Clear all', 'Removes the route, all points and all limits, to start again.', { when: hasRoute }],
  ]],
  ['Map', [
    ['map-routes', 'The routes found', 'Press one to choose it. Hold it, or right-click it, to save it for later, to remove it, or to continue with it alone.', { when: mapOnly }],
    ['map-full', 'Full screen', 'Only the map and the elevation profile. Press it again to go back.', { when: mapOnly }],
    ['map-whole', 'Whole route', 'Moves and zooms the map so that you see the whole route.', { when: mapOnly }],
    ['map-eye', 'Hide the route', 'Hides the line, so that you see whether a road, a track or a path lies below it. Press the eye again to show the route.', { when: mapOnly }],
    ['map-measure', 'Measure', 'Press the ruler, then two places on the map. You see the distance between them, the height of both, and the climb.', { when: mapOnly }],
    ['map-measure-touch', 'Measure with two fingers', 'Hold two fingers still on the map: you see the distance between them and the height of both places. Touch the map again to remove it.',
      { at: '.planner-map .leaflet-container', when: (x) => mapOnly(x) && x.touch }],
    ['map-layers', 'Map type and layers', 'Choose a topographic map, a street map or satellite images, and switch marked trails, water and shops on or off.', { at: '.planner-map .leaflet-control-layers', when: mapOnly }],
    ['map-legend', 'Legend', 'What the colours and signs on the map mean. You can also hide signs here.', { when: mapOnly }],
  ]],
  ['Elevation profile', [
    ['profile', 'Elevation profile', 'The ups and downs of the route, coloured by steepness. Move along it to see the same place on the map. Press the title to fold it.', { when: mapOnly }],
    ['profile-days', 'Hiking days', 'Press a day to see only that day, on the map and in the profile. Press it again for the whole route.', { when: mapOnly }],
    ['profile-play', 'Play the hike', 'A hiker walks your route on the map and in the profile, at your planned pace. Tooltips tell when climbs, water and shops come up.', { when: mapOnly }],
    ['play-bar', 'The player', 'Tap the map to pause, and again to go on. Slide to change the speed. Press the elevation profile to jump to another place.', { when: hasRoute }],
    ['play-facts', 'Numbers at the hiker', 'Shows or hides the bubble with km, time, speed and slope. Tooltips about water, shops and climbs stay.', { when: hasRoute }],
    ['profile-height', 'More room', 'Drag this line up or down to make the map or the profile larger.', { when: mapOnly }],
  ]],
  ['Menu', [
    ['menu-params', 'Hike plan parameters', 'All settings in one place: speed, breaks, days, pack and water.'],
    ['menu-share', 'Share', 'Send the plan to another hiker, or save it as GPX for a watch or as PDF to print.'],
    ['menu-offline', 'Offline', 'Stores everything that the open plan needs without internet.'],
    ['menu-data', 'Your data', 'Keep your plans the same on all your devices, make a backup, or delete plans.'],
    ['menu-landscape', 'Landscape view', 'Turns the app sideways, which gives a wider elevation profile.'],
    ['menu-dark', 'Dark mode', 'A dark screen, easier on the eyes in the evening.'],
    ['menu-help', 'Show help tooltips', 'Switches these explanations off. Switch them on again to see all of them from the beginning.'],
    ['menu-about', 'About', 'The version you use, who made the app, and what has changed lately.'],
  ]],
  ['Hike plan parameters', [
    ['paramSet', 'Parameter sets', 'Save the values below under a name and choose them again for a later hike.', { at: '#paramSet' }],
    ['movingSpeed', 'Moving speed', 'Your speed on flat ground without breaks. Slopes and your pack are added by the app.', { at: '#movingSpeed' }],
    ['waySpeed', 'Speed by path type', 'Footpaths are slower than dirt roads and paved ways. The app finds the path types on the map.', { at: '#waySpeed0' }],
  ]],
  ['Share', [
    ['share-link', 'Link', 'Whoever has the link can open this plan, but not change yours.'],
    ['share-file', 'Plan file', 'The whole plan as a file. Other map apps can open it as a normal GPX trail.'],
    ['exportFileName', 'File name', 'The name of the GPX file. Load it on a watch or in another map app.', { at: '#exportFileName' }],
    ['report', 'Save as PDF', 'This is your plan on paper. Choose “Save as PDF” as the printer, or print it.'],
  ]],
  ['Comparison as PDF', [
    ['pdf-comment', 'Your comment', 'Say which route you prefer and why. It stands at the top of the first page.'],
  ]],
  ['Your data', [
    ['data-Sync between devices', 'Sync between devices', 'Pair your phone and computer once. Saved plans are then the same on both, and only your devices can read them.'],
    ['data-My Garmin', 'My Garmin', 'Lets another device of yours send trails to your Garmin account too.'],
    ['data-Backup Saved & Recents', 'Backup', 'Download all plans as one file, and open it here to bring them back.'],
    ['data-Delete from this app', 'Delete', 'Clear plans or parameter sets. Deleted saved plans stay in the bin for 30 days.'],
  ]],
];

export const TIPS = GROUPS.flatMap(([group, tips]) => tips.map(([id, title, text, { at = `[data-help="${id}"]`, when = null } = {}]) => ({ id, group, title, text, at, when })));

// The tip to show, and the other ones waiting on this screen: { tip, rest } or null. seen(tip): whether its element is there
export function nextTip(closed, screen, seen) {
  const open = (t) => !closed.includes(t.id) && (!t.when || t.when(screen)) && seen(t);
  const tip = TIPS.find(open);
  return tip ? { tip, rest: TIPS.filter((t) => t !== tip && t.group === tip.group && open(t)) } : null;
}

// Where the box with the text goes: below its element, else above, beside it, or as low as possible.
// target: { left, top, width, height }; size: { width, height } of the box; room: the same of the app
const GAP = 12;
const EDGE = 8;
export function placeTip(target, size, room) {
  const inside = (x, length, all) => Math.max(EDGE, Math.min(x, all - length - EDGE));
  const left = inside(target.left + target.width / 2 - size.width / 2, size.width, room.width);
  const below = target.top + target.height + GAP;
  if (below + size.height + EDGE <= room.height) return { left, top: below };
  const above = target.top - GAP - size.height;
  if (above >= EDGE) return { left, top: above };
  const top = inside(target.top + target.height / 2 - size.height / 2, size.height, room.height);
  const right = target.left + target.width + GAP;
  if (right + size.width + EDGE <= room.width) return { left: right, top };
  if (target.left - GAP - size.width >= EDGE) return { left: target.left - GAP - size.width, top };
  return { left, top: inside(below, size.height, room.height) };
}

const KEY = 'helpTips'; // { on, closed: [id] }
export function readTips(text) {
  try {
    const { on, closed } = JSON.parse(text) ?? {};
    return { on: on !== false, closed: Array.isArray(closed) ? closed.filter((x) => typeof x === 'string') : [] };
  } catch { return { on: true, closed: [] }; }
}
export function loadTips() {
  try { return readTips(localStorage.getItem(KEY)); } catch { return readTips(null); }
}
export function saveTips(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage may be blocked: they come back next time */ }
}
