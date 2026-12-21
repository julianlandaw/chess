// Paths use UCI moves from the initial position, so two transpositions may
// carry different notes. A line stores its entire path, including its prefix.
const Notation = (() => {
  const marks = ['', '!', '?', '!!', '??', '!?', '?!'];
  const empty = () => ({ notes: {}, lines: [] });
  function addLine(study, path, main) {
    const prefix = (a, b) => a.length <= b.length && a.every((v, i) => b[i] === v);
    if (!path.length || prefix(path, main) || study.lines.some((b) => prefix(path, b))) return;
    study.lines = study.lines.filter((a) => !prefix(a, path));
    study.lines.push(path.slice());
  }
  function removeLine(study, path, main) {
    study.lines = study.lines.filter((line) => line !== path);
    const remaining = [main, ...study.lines];
    // Keep notes on the shared portion of a sibling or the recorded score.
    const shared = remaining.reduce((longest, line) => {
      let i = 0;
      while (i < path.length && path[i] === line[i]) i++;
      return Math.max(longest, i);
    }, 0);
    for (let i = path.length; i > shared; i--) delete study.notes[path.slice(0, i).join(' ')];
  }
  function read(text, source) {
    const study = empty();
    const main = source.moves.map(Rules.uci);
    const body = text.replace(/^\s*\[\w+\s+"(?:[^"\\]|\\.)*"\s*\]\s*$/gm, '');
    if (!/[{(;!?$]/.test(body)) return study;
    let game = Rules.board(source.startFen),
      path = [],
      fens = [source.startFen];
    const stack = [];
    function note() {
      return (study.notes[path.join(' ')] ??= {});
    }
    for (let raw of body.match(/\{[^}]*\}|;[^\n]*|[()]|\$\d+|[^\s{}();$]+/g) || []) {
      if (raw === '(') {
        if (!path.length || stack.length >= 64) throw Error('Invalid variation nesting.');
        stack.push({ game, path, fens });
        path = path.slice(0, -1);
        fens = fens.slice(0, -1);
        game = Rules.board(fens.at(-1));
        continue;
      }
      if (raw === ')') {
        if (!stack.length) throw Error('Unexpected end of variation.');
        addLine(study, path, main);
        ({ game, path, fens } = stack.pop());
        continue;
      }
      if (raw.startsWith('{') || raw.startsWith(';')) {
        const n = note();
        const clean = raw
          .slice(1, raw.startsWith('{') ? -1 : undefined)
          .replace(/\[%(cal|csl)\s+([^\]]+)\]/gi, (_, type, values) => {
            for (const s of values.split(',')) {
              const shape = s.trim();
              if (/^[GRYB][a-h][1-8]([a-h][1-8])?$/.test(shape)) (n.shapes ??= []).push(shape);
            }
            return '';
          })
          .trim();
        if (clean) n.text = [n.text, clean].filter(Boolean).join(' ');
        continue;
      }
      raw = raw.replace(/^\d+\.(?:\.\.)?|^\.\.\./, '');
      if (!raw || ['*', '1-0', '0-1', Rules.draw].includes(raw)) continue;
      if (raw.startsWith('$')) {
        if (marks[Number(raw.slice(1))]) note().mark = marks[Number(raw.slice(1))];
        continue;
      }
      const mark = raw.match(/[!?]{1,2}$/)?.[0];
      const san = raw
        .replace(/[!?]+$/, '')
        .replace(/^0-0-0/, 'O-O-O')
        .replace(/^0-0/, 'O-O');
      if (san) {
        const m = game.move(san);
        if (!m) throw Error('Illegal variation move ' + san + '.');
        path.push(Rules.uci(m));
        fens.push(game.fen());
      }
      if (mark) note().mark = mark;
    }
    if (stack.length) throw Error('Unclosed variation.');
    return study;
  }
  function exportGame(source, study = source.study) {
    if (!study || (!study.lines.length && !Object.keys(study.notes).length)) return source.pgn;
    const main = source.moves.map(Rules.uci);
    const children = new Map();
    for (const line of [main, ...study.lines]) {
      let key = '';
      for (const uci of line) {
        if (!children.has(key)) children.set(key, new Set());
        children.get(key).add(uci);
        key = (key + ' ' + uci).trim();
      }
    }
    function comment(key) {
      const n = study.notes[key];
      if (!n) return '';
      const shapes = n.shapes || [];
      const fields = [n.text?.replace(/[{}]/g, '')];
      for (const [tag, len] of [
        ['cal', 5],
        ['csl', 3],
      ]) {
        const codes = shapes.filter((s) => s.length === len);
        if (codes.length) fields.push('[%' + tag + ' ' + codes.join(',') + ']');
      }
      const body = fields.filter(Boolean).join(' ');
      return body ? ' {' + body + '}' : '';
    }
    const finalKey = main.join(' ');
    function line(fen, key, first, variation = false, extension = false) {
      const game = Rules.board(fen);
      const pieces = [];
      while (first) {
        const previous = game.fen(),
          prefix = key;
        const numbered = game.turn() === 'w' || !pieces.length;
        const m = game.move(Rules.move(first));
        if (!m) throw Error('Cannot export a move from this position.');
        key = (key + ' ' + first).trim();
        pieces.push(
          (numbered ? previous.split(' ')[5] + (m.color === 'w' ? '. ' : '... ') : '') +
            m.san +
            (extension && key === finalKey ? '' : (study.notes[key]?.mark || '') + comment(key)),
        );
        if (!variation)
          for (const sibling of children.get(prefix) || []) {
            if (sibling !== first) pieces.push('(' + line(previous, prefix, sibling, true) + ')');
          }
        variation = false;
        const next = children.get(key)?.values().next().value;
        // A continuation from the recorded final board is an alternative
        // beginning with the last recorded move.
        if (next && key === finalKey && !extension) {
          pieces.push('(' + line(previous, prefix, first, true, true) + ')');
          break;
        }
        first = next;
      }
      return pieces.join(' ');
    }
    const tags = source.pgn.split('\n\n')[0];
    return (
      tags +
      '\n\n' +
      [
        comment('').trim(),
        line(source.startFen, '', children.get('')?.values().next().value),
        source.end?.result || '*',
      ]
        .filter(Boolean)
        .join(' ')
    );
  }
  function split(text) {
    const games = [];
    let block = [],
      played = false,
      comment = false;
    const tags = new Set();
    for (const line of text
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n')
      .split('\n')) {
      const tag = !comment && line.match(/^\s*\[(\w+)\s+"/)?.[1];
      if (tag && (played || tags.has(tag))) {
        games.push(block.join('\n').trim());
        block = [];
        played = false;
        tags.clear();
      }
      if (tag) tags.add(tag);
      else {
        if (line.trim() && !comment && !/^\s*[;{]/.test(line)) played = true;
        for (const c of line) {
          if (c === ';' && !comment) break;
          if (c === '{') comment = true;
          if (c === '}') comment = false;
        }
      }
      block.push(line);
    }
    games.push(block.join('\n').trim());
    return games.filter(Boolean);
  }
  return { marks, empty, read, addLine, removeLine, exportGame, split };
})();
