// Browser-side ESPN postseason fetch. Used as a fallback when the server cannot reach ESPN.
// Returns a slimmed-down event list that the API re-parses itself.
export async function fetchPostseasonEvents() {
  const seen = new Map();
  for (const week of [1, 2, 3, 4]) {
    const url = `https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?groups=80&week=${week}&seasontype=3&year=2026&limit=100`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`ESPN ${res.status}`);
      for (const ev of (await res.json()).events || []) seen.set(ev.id, ev);
    } catch (e) { if (week === 1) throw e; }
  }
  const data = { events: [...seen.values()] };
  return (data.events || []).map((ev) => {
    const c = (ev.competitions && ev.competitions[0]) || {};
    return {
      id: ev.id, date: ev.date, name: ev.name, shortName: ev.shortName,
      season: ev.season && { type: ev.season.type },
      notes: (ev.notes || c.notes || []).slice(0, 1).map((n) => ({ headline: n.headline })),
      status: { type: ev.status && ev.status.type && { name: ev.status.type.name, state: ev.status.type.state, completed: ev.status.type.completed } },
      competitions: [{
        status: { type: ev.status && ev.status.type && { name: ev.status.type.name, state: ev.status.type.state, completed: ev.status.type.completed } },
        venue: c.venue && { fullName: c.venue.fullName, address: c.venue.address && { city: c.venue.address.city, state: c.venue.address.state } },
        broadcasts: (c.broadcasts || []).slice(0, 2).map((b) => ({ names: b.names })),
        competitors: (c.competitors || []).map((k) => ({ homeAway: k.homeAway, score: k.score, winner: k.winner, team: k.team && { id: k.team.id, location: k.team.location, displayName: k.team.displayName, shortDisplayName: k.team.shortDisplayName, abbreviation: k.team.abbreviation } })),
      }],
    };
  });
}
