// Days of a hike without a shop or water near the route: what to tell the person. No React, so it can be tested on its own.

const list = (days) => (days.length === 1 ? `Day ${days[0]}` : days.length === 2 ? `Days ${days[0]} and ${days[1]}` : `Days ${days[0]} to ${days[days.length - 1]}`);
// [2, 3, 5] -> [[2, 3], [5]]
const runs = (days) => days.reduce((out, d) => { const last = out[out.length - 1]; if (last && last[last.length - 1] === d - 1) last.push(d); else out.push([d]); return out; }, []);

// noFood, noWater: numbers of the days without any such place near the route; empty while a list is not loaded.
// A hike of one day needs no shop, so it is only told about water. Returns the sentences, at most one per run of days
export function supplyWarnings({ noFood, noWater, days }) {
  const water = days > 1 ? runs(noWater).map((d) => `${list(d)}: no water point near the route. Carry all the water for ${d.length > 1 ? 'these days' : 'the day'}, or leave some along the way before.`)
    : noWater.length ? ['No water point near the route. Carry all the water for the day.'] : [];
  const food = days > 1 ? runs(noFood).map((d) => `${list(d)}: no shop, café, fuel station or village near the route. Carry food for ${d.length > 1 ? `these ${d.length} days` : 'the day'}.`) : [];
  return [...food, ...water];
}
