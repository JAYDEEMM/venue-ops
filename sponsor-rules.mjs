// Sponsorship value math, shared by the build and the page (no Node imports).
// In-venue impressions = capacity × fill rate × reach × count per show; broadcast impressions = viewers × count per show;
// media value = impressions ÷ 1,000 × CPM. Every rate comes from sponsors.json and is an assumption.

export function seasonWindow(slug, today) {
  const y = Number(today.slice(0, 4));
  if (slug === 'tmobile') return { start: `${y}-01-01`, end: `${y}-12-31`, label: `${y} season` };
  const s = today.slice(5) <= '01-31' ? y - 1 : y; // January belongs to last fall's season; Feb–Aug looks ahead
  return { start: `${s}-09-01`, end: `${s + 1}-01-31`, label: `${s} NFL season` };
}

const v = (x) => x?.value ?? 0;
const sum = (xs, k) => xs.reduce((n, x) => n + x[k], 0);

export function assetLine(asset, shows, config, venue) {
  const t = config.assets[asset.type];
  const fits = shows.filter((s) => t.appliesTo.includes(s.type));
  const fill = config.fill[venue.slug] ?? {};
  const inVenue = fits.reduce((n, s) => n + venue.capacity.value * v(fill[s.tier]) * v(t.reach) * asset.perShow, 0);
  const broadcast = t.onBroadcast ? fits.reduce((n, s) => n + v(config.viewers[s.broadcast]) * asset.perShow, 0) : 0;
  return { type: asset.type, label: t.label, perShow: asset.perShow, shows: fits.length, inVenue, broadcast,
    value: inVenue / 1000 * v(t.cpm) + broadcast / 1000 * v(t.broadcastCpm) };
}

function totals(sponsor, shows, config, venue) {
  const lines = sponsor.assets.map((x) => assetLine(x, shows, config, venue));
  const fits = (s) => sponsor.assets.some((x) => config.assets[x.type].appliesTo.includes(s.type));
  return { lines, shows: shows.filter(fits).length, inVenue: sum(lines, 'inVenue'), broadcast: sum(lines, 'broadcast'), value: sum(lines, 'value') };
}

export function sponsorCard(sponsor, shows, config, venue) {
  const all = totals(sponsor, shows, config, venue);
  const { lines: _d, ...delivered } = totals(sponsor, shows.filter((s) => s.delivered), config, venue);
  const { lines: _p, ...projected } = totals(sponsor, shows.filter((s) => !s.delivered), config, venue);
  const fee = v(sponsor.fee), counted = all.shows;
  // A fee buys a whole season, so compare per show; a mix that fits half this season's shows expects half a typical season.
  const typical = Math.max(1, Math.round(v(config.typicalShows[venue.slug]) * (shows.length ? counted / shows.length : 1)));
  const ratio = counted >= 3 && fee > 0 ? (all.value / counted) / (fee / typical) : null;
  return { id: sponsor.id, name: sponsor.name, fee, assets: all.lines, delivered, projected,
    inVenue: all.inVenue, broadcast: all.broadcast, value: all.value, counted, typical, ratio,
    coverage: `based on ${counted} of a typical ${typical} shows` };
}

// Stadium-scale values to the nearest $10,000; small arena values to 2 significant figures, so they never read $0.
export const money = (n) => `$${(n >= 1e5 ? Math.round(n / 1e4) * 1e4 : Number(n.toPrecision(2))).toLocaleString('en-US')}`;
const shows = (n) => `${n} show${n === 1 ? '' : 's'}`;
const whose = (name) => name.endsWith('s') ? `${name}'` : `${name}'s`;
export const count = (n) => n >= 1e6 ? `${Number((n / 1e6).toPrecision(3))}M` : Number(n.toPrecision(3)).toLocaleString('en-US');
export const ratioText = (r) => `${Number(r.toPrecision(2))}×`;

// Why a card has no ratio; null when it has one. The card and its note say the same thing.
export const ratioReason = (c) => c.ratio !== null ? null : c.fee <= 0 ? 'the fee is $0'
  : c.counted === 0 ? "none of these assets count at this season's shows yet" : `not enough shows yet (${c.counted} of a typical ${c.typical})`;

export function noteFacts(card, venueName) {
  return [
    `Sponsor: ${card.name} (sample sponsor) at ${venueName}`,
    `Fee: ${money(card.fee)} (assumed)`,
    `Media value: ${money(card.value)} across ${shows(card.counted)}`,
    `In-venue impressions: ${count(card.inVenue)}; broadcast impressions: ${count(card.broadcast)}`,
    `Delivered so far: ${shows(card.delivered.shows)}; projected: ${card.projected.shows} more`,
    ...card.assets.map((x) => `${x.label}: ${money(x.value)}`),
    card.ratio === null ? `Value-to-fee comparison: none, ${ratioReason(card)}` : `Value per show is ${ratioText(card.ratio)} the fee per show (${card.coverage})`,
  ].join('\n');
}

export function templateNote(card, venueName) {
  const top = [...card.assets].sort((x, y) => y.value - x.value)[0];
  return [
    `${whose(card.name)} partnership at ${venueName} is on track for an estimated ${money(card.value)} in media value across ${shows(card.counted)},`,
    `from ${count(card.inVenue)} in-venue and ${count(card.broadcast)} broadcast impressions.`,
    top && top.value > 0 ? `${top.label} was the strongest asset (${money(top.value)}).` : '',
    card.ratio === null ? `No value-to-fee comparison yet: ${ratioReason(card)}.`
      : `Value per show runs ${ratioText(card.ratio)} the fee per show, ${card.coverage}.`,
  ].filter(Boolean).join(' ');
}
