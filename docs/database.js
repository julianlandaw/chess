// Public, read-only sources. The pinned archive keeps game numbers stable across searches.
const GameDatabase = (() => {
  const archive =
    'https://raw.githubusercontent.com/mainali123/Chess-Dataset/5721c8a71a0f9850d54fe6d5b2d8060abcab1357/';
  const catalog = new Map();
  const normalize = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const players = [
    'Alexander Alekhine',
    'Viswanathan Anand',
    'Levon Aronian',
    'Alexander Beliavsky',
    'Mikhail Botvinnik',
    'David Bronstein',
    'José Raúl Capablanca',
    'Magnus Carlsen',
    'Fabiano Caruana',
    'Max Euwe',
    'Bobby Fischer',
    'Boris Gelfand',
    'Efim Geller',
    'Svetozar Gligorić',
    'Alexander Grischuk',
    'Boris Gulko',
    'Vassily Ivanchuk',
    'Dmitry Jakovenko',
    'Anatoly Karpov',
    'Garry Kasparov',
    'Paul Keres',
    'Alexander Khalifman',
    'Viktor Korchnoi',
    'Vladimir Kramnik',
    'Bent Larsen',
    'Emanuel Lasker',
    'Shakhriyar Mamedyarov',
    'Alexander Morozevich',
    'Miguel Najdorf',
    'Hikaru Nakamura',
    'Aron Nimzowitsch',
    'Tigran Petrosian',
    'Judit Polgár',
    'Lev Polugaevsky',
    'Lajos Portisch',
    'Samuel Reshevsky',
    'Richard Réti',
    'Nigel Short',
    'Wesley So',
    'Ivan Sokolov',
    'Boris Spassky',
    'Wilhelm Steinitz',
    'Peter Svidler',
    'Mark Taimanov',
    'Mikhail Tal',
    'Jan Timman',
    'Veselin Topalov',
  ];
  for (const player of players) {
    const surname = player.split(' ').at(-1).normalize('NFD').replace(/\p{M}/gu, '');
    catalog.set(player, 'Extracted_Chess_Players/' + (surname === 'Polgar' ? 'PolgarJ' : surname));
  }
  function events(folder, prefix, label, years) {
    for (const year of years.split(' ').reverse())
      catalog.set(label + ' ' + year, folder + '/' + prefix + year);
  }
  // The spelling of the championship directory comes from the upstream repository.
  const world = 'World_Chess_Champoinship';
  const candidates = 'Chess_Candidates_and_Interzonals';
  events(
    world,
    'WorldChamp',
    'World Championship',
    '1886 1889 1890 1892 1894 1896 1907 1908 1909 1910a 1910b 1921 1927 1929 1934 1935 1937 1948 1951 1954 1957 1958 1960 1961 1963 1966 1969 1972 1978 1981 1984 1985 1986 1987 1990 2000 2004 2006 2007 2008',
  );
  events(world, 'FideChamp', 'FIDE Championship', '1993 1996 1998 1999 2000 2002 2004 2005');
  events(world, 'PCAChamp', 'PCA Championship', '1993 1995');
  events(
    candidates,
    'Candidates',
    'Candidates',
    '1950 1953 1956 1959 1962 1965 1968 1971 1974 1977 1980 1983 1985 1988 1990 1994 2011 2013 2014 2016 2018 2020 2022',
  );
  events(candidates, 'PCACand', 'PCA Candidates', '1994');
  events(
    candidates,
    'Interzonal',
    'Interzonal',
    '1948 1952 1955 1958 1962 1964 1967 1970 1973a 1973b 1976a 1976b 1979a 1979b 1982a 1982b 1982c 1985a 1985b 1985c 1987a 1987b 1987c 1990 1993',
  );

  function findCollection(input) {
    const query = normalize(input.trim());
    if (!query) return;
    if (['robert fischer', 'robert james fischer'].includes(query)) return 'Bobby Fischer';
    const matches = [...catalog.keys()].filter((name) => normalize(name).includes(query));
    return (
      matches.find(
        (name) =>
          normalize(name) === query || (players.includes(name) && normalize(name).endsWith(' ' + query)),
      ) || (matches.length === 1 ? matches[0] : undefined)
    );
  }

  function username(input) {
    const name = input.trim().replace(/^@/, '');
    if (!/^[a-z0-9_-]{2,30}$/i.test(name)) throw Error('Enter an exact username, without a profile URL.');
    return name;
  }

  // Read just the headers here. The normal PGN importer validates moves on Review or Save.
  function headers(pgn) {
    const tags = new Map();
    for (const [, key, value] of pgn.matchAll(/^\[(\w+)\s+"([^"\r\n]*)"\s*\]/gm)) {
      if (value && !/^[?.-]+$/.test(value)) tags.set(key, value);
    }
    return tags;
  }
  function title(tags) {
    if (tags.has('White') && tags.has('Black')) return tags.get('White') + ' vs ' + tags.get('Black');
  }
  function details(tags, speed) {
    const date = tags.get('Date')?.replace(/(\.\?\?)+$/, '');
    const round = tags.get('Round');
    return [date, tags.get('Event'), round && 'Round ' + round, speed, tags.get('ECO')]
      .filter(Boolean)
      .join(' · ');
  }
  // Keep the archive key independent of locale, including partially dated PGNs.
  function monthKey(date) {
    const match = /^(\d{4})[.\/-](0[1-9]|1[0-2])(?:[.\/-]|$)/.exec(date);
    return match ? match[1] + '/' + match[2] : '';
  }
  function entry(id, pgn, speed) {
    if (typeof pgn !== 'string' || !/^\s*\d+\./m.test(pgn)) return;
    const tags = headers(pgn);
    if (!['1-0', '0-1', '1/2-1/2'].includes(tags.get('Result'))) return;
    const name = title(tags) || 'Unknown players';
    const date = tags.get('Date') || tags.get('UTCDate');
    const description = [Rules.chess960(tags) && 'Chess960', details(tags, speed)]
      .filter(Boolean)
      .join(' · ');
    const search = normalize([name, description, tags.get('Site'), tags.get('Opening')].join(' '));
    return {
      id,
      pgn,
      chess960: Rules.chess960(tags),
      name,
      details: description,
      month: monthKey(date),
      date,
      event: tags.get('Event'),
      eco: tags.get('ECO'),
      year: date?.match(/^\d{4}/)?.[0],
      search,
      result: tags.get('Result'),
      white: tags.get('White'),
      black: tags.get('Black'),
      whiteElo: Number(tags.get('WhiteElo')) || 0,
      blackElo: Number(tags.get('BlackElo')) || 0,
    };
  }

  function matches(game, f) {
    for (const [field, filter] of [
      ['white', 'whiteName'],
      ['black', 'blackName'],
      ['event', 'eventName'],
    ]) {
      if (f[filter] && !normalize(game[field] || '').includes(normalize(f[filter]))) return false;
    }
    if (f.ecoCode && !normalize(game.eco || '').startsWith(normalize(f.ecoCode))) return false;
    if (f.dateFrom || f.dateTo) {
      const parts = /^(\d{4})(?:[.\/-](\d{2}))?(?:[.\/-](\d{2}))?/.exec(game.date || '');
      if (!parts) return false;
      const [, y, m, d] = parts;
      const start = [y, m || '01', d || '01'].join('-'),
        end = [y, m || '12', d || '31'].join('-');
      if ((f.dateFrom && end < f.dateFrom) || (f.dateTo && start > f.dateTo)) return false;
    }
    return true;
  }
  function lengthMatches(pgn, f, moves) {
    try {
      moves ||= Math.ceil(Rules.mainline(pgn).words.length / 2);
      return (!f.minMoves || moves >= f.minMoves) && (!f.maxMoves || moves <= f.maxMoves);
    } catch {
      return false;
    }
  }

  function playerSide(game, player, source) {
    if (source === 'historical' && !players.includes(player)) return '';
    const historical = source === 'historical';
    const target = normalize(historical ? player.split(' ').at(-1) : player);
    function matches(raw) {
      const name = normalize(raw || '');
      return historical
        ? name.split(',')[0].trim() === target || name.endsWith(' ' + target)
        : name === target;
    }
    return (matches(game.white) ? 'w' : '') + (matches(game.black) ? 'b' : '');
  }

  const retryAfter = new Map();
  async function request(url, signal, accept = 'application/json') {
    const host = new URL(url).host;
    const limited = 'Too many requests. Wait a minute before trying again.';
    if (retryAfter.get(host) > Date.now()) throw Error(limited);
    const response = await fetch(url, { signal, credentials: 'omit', headers: { Accept: accept } });
    if (response.status === 429) {
      retryAfter.set(host, Date.now() + 60000);
      throw Error(limited);
    }
    if (response.status === 404) throw Error('Archive unavailable. Check the name or try again later.');
    if (response.status === 403) throw Error('This source blocked the request. Try again later.');
    if (!response.ok) throw Error('Source unavailable (' + response.status + '). Try again later.');
    return response;
  }

  function variantScore(pgn, fen) {
    if (typeof pgn !== 'string') return;
    const tags = headers(pgn);
    if (!tags.has('FEN') && fen && /^[a-zA-Z0-9 /-]+$/.test(fen)) pgn = '[FEN "' + fen + '"]\n' + pgn;
    if (!tags.has('Variant')) pgn = '[Variant "Chess960"]\n' + pgn;
    return pgn;
  }

  // Stream the full export in newest-first order. Deliver small batches so a
  // player can browse and filter long histories while the download continues.
  async function lichess(player, signal, onBatch, until, activity = () => {}, chess960 = false) {
    const params = new URLSearchParams({
      perfType: chess960 ? 'chess960' : 'bullet,blitz,rapid,classical,ultraBullet,correspondence',
      pgnInJson: 'true',
      opening: 'true',
    });
    if (until) params.set('until', until);
    const url = 'https://lichess.org/api/games/user/' + username(player) + '?' + params;
    const response = await request(url, signal, 'application/x-ndjson');
    if (!response.body) return;
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '',
      batch = [],
      cursor,
      size = 20,
      last = Date.now();
    async function flush() {
      await onBatch(batch, cursor);
      batch = [];
      size = 100;
      last = Date.now();
    }
    try {
      while (true) {
        activity();
        const { done, value } = await reader.read();
        const lines = (pending + (value || '')).split('\n');
        pending = done ? '' : lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          const row = JSON.parse(line);
          cursor = row.createdAt;
          if (row.variant !== (chess960 ? 'chess960' : 'standard') || !row.id || !/^[\w-]+$/.test(row.id))
            continue;
          const game = entry(
            'lichess-' + row.id,
            chess960 ? variantScore(row.pgn, row.initialFen) : row.pgn,
            row.speed,
          );
          if (!game) continue;
          if (Number.isFinite(cursor)) game.month = monthKey(new Date(cursor).toISOString().slice(0, 10));
          batch.push(game);
          if (batch.length >= size) await flush();
        }
        if (batch.length && (done || Date.now() - last >= 1000)) await flush();
        if (done) break;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  const chessUrl = (player) =>
    'https://api.chess.com/pub/player/' + username(player).toLowerCase() + '/games/';
  const monthPattern = /^\d{4}\/(?:0[1-9]|1[0-2])$/;
  async function months(player, signal) {
    const response = await request(chessUrl(player) + 'archives', signal);
    const { archives } = await response.json();
    // Only use the date. Never follow a URL supplied in an archive response.
    const dates = archives.map((url) => url.slice(-7)).filter((date) => monthPattern.test(date));
    return [...new Set(dates)].sort().reverse();
  }
  async function chesscom(player, month, signal, chess960 = false) {
    if (!monthPattern.test(month)) throw Error('Choose an available month.');
    const response = await request(chessUrl(player) + month, signal);
    const { games } = await response.json();
    return games
      .filter((g) => g.rules === (chess960 ? 'chess960' : 'chess'))
      .reverse()
      .map((g) => {
        const key = g.url?.match(/\/(live|daily)\/([\w-]+)\/?$/);
        const game =
          key &&
          entry(
            'chesscom-' + key[1] + '-' + key[2],
            chess960 ? variantScore(g.pgn, g.initial_setup) : g.pgn,
            g.time_class,
          );
        // Daily games can start in a different month from their archive.
        if (game) game.month = month;
        return game;
      })
      .filter(Boolean);
  }
  async function historical(collection, signal) {
    const path = catalog.get(collection);
    if (!path) throw Error('Choose a player or event from the historical archive.');
    const response = await request(archive + path + '.pgn', signal, 'text/plain');
    const data = await response.arrayBuffer();
    let text = new TextDecoder().decode(data);
    if (text.includes('\ufffd')) text = new TextDecoder('windows-1252').decode(data);
    const key = 'history-' + path.split('/').at(-1) + '-';
    const games = text
      .trim()
      .split(/(?=^\[Event\s+")/m)
      .map((pgn, i) => entry(key + i, pgn.trim()))
      .filter(Boolean);
    return path.startsWith('Extracted_Chess_Players/') ? games.reverse() : games;
  }
  return {
    collections: [...catalog.keys()],
    isPlayer: (name) => players.includes(name),
    findCollection,
    normalize,
    username,
    playerSide,
    monthKey,
    matches,
    lengthMatches,
    headers,
    title,
    details,
    lichess,
    months,
    chesscom,
    historical,
  };
})();
