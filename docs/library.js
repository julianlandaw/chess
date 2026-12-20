function downloadGame(pgn, id) {
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(new Blob([pgn + '\n'], { type: 'application/x-chess-pgn' }));
  anchor.download = 'quiet-knight-' + id + '.pgn';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
function annotated(record){
  return record.study?Notation.exportGame(new GameSession(record)):record.pgn;
}
let librarySearch;
function renderGames(limit=40) {
  librarySearch?.terminate();
  const list = $('saved-games');
  list.replaceChildren();
  const all=Library.list('games');
  const groups=[...new Set([...Library.read('collections',[]),...all.map(g=>g.collection)].filter(Boolean))].sort();
  const collection=$('localCollection').value;
  $('localCollection').replaceChildren(new Option('All collections',''),...groups.map(g=>new Option(g,g)));
  $('localCollection').value=groups.includes(collection)?collection:'';
  $('collectionNames').replaceChildren(...groups.map(g=>new Option(g,g)));
  const query=GameDatabase.normalize($('localQuery').value.trim()).split(/\s+/);
  const candidates=all.filter(g=>(!$('localCollection').value||g.collection===collection)&&query.every(q=>GameDatabase.normalize(g.pgn+' '+g.result+' '+(g.collection||'')).includes(q)));
  let target;
  if($('localFen').value.trim()){
    try{target=PositionSearch.parse($('localFen').value);}catch(e){$('libraryCount').textContent=e.message;return;}
  }
  if(!target)return display(candidates);
  $('libraryCount').textContent='Checking positions…';
  const worker=librarySearch=new Worker('search-worker.js'),matches=[];
  worker.onmessage=({data})=>{
    if(worker!==librarySearch)return;
    if(data.done){worker.terminate();display(matches);}
    else if(data.i!==undefined)matches.push({...candidates[data.i],matchPly:data.ply});
  };
  worker.onerror=()=>{$('libraryCount').textContent='Could not check positions.';};
  worker.postMessage({games:candidates.map(g=>g.pgn),target});
  function display(games){
  $('libraryCount').textContent=games.length+' of '+all.length+' saved games';
  if (!games.length)
    list.append(
      element(
        'p',
        'empty-state',
        'Save a search result, import a PGN or finish a game to see it here. Review keeps your current board intact.',
      ),
    );
  for (const saved of games.slice(0,limit)) {
    const card = element('article', 'saved-game');
    const heading = element('div', 'saved-game-head');
    const actions = element('div', 'saved-actions');
    const tags = saved.imported && GameDatabase.headers(saved.pgn || '');
    const players = tags && GameDatabase.title(tags);
    const label = players
      ? [saved.result, GameDatabase.details(tags)].filter(Boolean).join(' · ')
      : saved.imported
        ? 'PGN'
        : saved.mode === 'computer'
          ? 'vs Stockfish'
          : 'Two players';
    heading.append(
      element('strong', '', players || saved.result),
      element('span', '', new Date(saved.date).toLocaleDateString()),
    );
    const folder=element('select','folder-picker');
    folder.setAttribute('aria-label','Collection for '+(players||saved.result));
    folder.append(new Option('Unfiled',''),...groups.map(name=>new Option(name,name)));
    folder.value=saved.collection||'';
    folder.onchange=()=>{Vault.save({...Vault.find(saved.id),collection:folder.value});renderGames();};
    card.append(heading, element('span', '', label + ' · ' + saved.plies + ' half-moves'+(saved.parentId?' · Branch':'')),folder, actions);
    function open(resume) {
      try {
        const game = new GameSession(saved);
        if (resume) replaceGame(game);
        else switchTab('review', game, saved.matchPly??(players ? 0 : undefined));
      } catch (err) {
        $('importFeedback').textContent = err.message;
      }
    }
    actions.append(
      button('Review', () => open(false)),
      button('Resume', () => open(true), 'mini-button resume-game'),
      button('Copy PGN', (e) => copyText(annotated(saved), e.currentTarget, 'Copy PGN'), 'mini-button copy-game'),
      button('PGN ↓', () => downloadGame(annotated(saved), saved.id)),
      button(
        'Delete',
        () =>
          confirmAction('Delete this saved game?', () => {
            Vault.delete(saved.id);
            Vault.remove('reports', saved.id).catch(Vault.warning);
            renderGames();
          }),
        'mini-button danger delete-game',
      ),
    );
    list.append(card);
  }
  if(games.length>limit)list.append(button('Show more saved games',()=>renderGames(limit+40)));
  }
}
function renderProgress() {
  const log = $('progressBody');
  const stats = Library.list('stats').filter(s=>!s.imported);
  const drills = Library.list('drills').filter(d=>!d.imported);
  const due = drills.filter((d) => d.due <= Date.now()).length;
  const games = Library.list('games').filter((g) => g.end && g.mode === 'computer' && !g.imported);
  const wins = games.filter((g) => g.end.result === Rules.win(g.color)).length;
  const draws = games.filter((g) => g.end.result === Rules.draw).length;
  log.replaceChildren();
  const counters = element('div', 'analysis-summary progress-stats');
  for (const [label, set] of [
    ['Tactics', QK_PUZZLES],
    ['Openings', Openings],
    ['Endgames', Endgames],
  ]) {
    counters.append(
      metric(set.filter((item) => practice.solved.has(item.id)).length + '/' + set.length, label),
    );
  }
  log.append(
    counters,
    element('h3', '', 'Computer games'),
    element(
      'p',
      '',
      wins +
        ' wins · ' +
        draws +
        ' draws · ' +
        (games.length - wins - draws) +
        ' losses in the game library.',
    ),
  );
  log.append(element('h3', '', 'Accuracy over time'));
  const recent = stats
    .filter((s) => s.accuracy !== null)
    .slice(0, 8)
    .reverse();
  if (recent.length) {
    const trend = element('div', 'trend');
    for (const entry of recent) {
      const column = element('div', 'trend-col');
      const bar = element('div', 'trend-bar');
      bar.style.height = entry.accuracy + 'px';
      column.title = new Date(entry.date).toLocaleString() + ' · ' + entry.plies + ' moves';
      column.append(element('span', '', entry.accuracy + '%'), bar);
      trend.append(column);
    }
    log.append(
      trend,
      element(
        'p',
        '',
        'Last ' +
          recent.length +
        ' personal reviews, oldest first. Computer games count your moves. Local games count both sides.',
      ),
    );
    const counts = {};
    for (const entry of stats)
      for (const [theme, n] of Object.entries(entry.counts || {})) counts[theme] = (counts[theme] || 0) + n;
    log.append(element('h3', '', 'Recurring mistakes'));
    const themes = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!themes.length) log.append(element('p', '', 'No mistakes recorded yet.'));
    for (const [theme, n] of themes) {
      const line = element('div', 'saved-game-head');
      line.append(element('span', '', theme), element('strong', '', n));
      log.append(line);
    }
  } else log.append(element('p', '', 'Analyze a game in Review to start tracking mistakes and accuracy.'));
  log.append(
    element(
      'p',
      'insight',
      due +
        ' of ' +
        drills.length +
        ' personal exercises due. Solved positions return after longer intervals.',
    ),
  );
  $('practiceMistakes').disabled = !drills.length;
  const training=Object.entries(Library.read('training',{}));
  if(training.length){
    log.append(element('h3','','First move accuracy'),element('small','','Correct without hints on the first attempt in each lesson.'));
    for(const [topic,{tries,correct}] of training){
      const row=element('div','saved-game-head');
      row.append(element('span','',topic),element('strong','',correct+' / '+tries+' · '+Math.round(100*correct/tries)+'%'));
      log.append(row);
    }
  }
  log.append(element('h3','','Study games'),element('p','',Library.list('stats').filter(s=>s.imported).length+' imported games analyzed · '+Library.list('drills').filter(d=>d.imported).length+' game puzzles'));
}
function bindLibrary() {
  bindBackup();
  $('localQuery').oninput=$('localFen').oninput=$('localCollection').onchange=()=>renderGames();
  $('localPlay').onclick=()=>{$('localFen').value=session.game.fen();renderGames();};
  $('localReview').onclick=()=>{
    if(!review.source){$('libraryCount').textContent='Open a game in Review first.';return;}
    $('localFen').value=review.game.fen();renderGames();
  };
  $('resetLocal').onclick=()=>{$('localQuery').value=$('localCollection').value=$('localFen').value='';renderGames();};
  $('createCollection').onclick=()=>{
    const name=$('newCollection').value.trim();
    if(!name)return;
    Library.write('collections',[...new Set([...Library.read('collections',[]),name])]);
    $('newCollection').value='';renderGames();
  };
  $('downloadCurrent').onclick = () => downloadGame(Notation.exportGame(session), session.id);
  $('practiceMistakes').onclick = () => {
    practice.mode = 'personal';
    practice.index = 0;
    switchTab('puzzles');
  };
  $('pgnFile').onchange = async () => {
    const file = $('pgnFile').files[0];
    if (!file) return;
    if (file.size > 50000000) {
      $('importFeedback').textContent = 'Choose a file under 50 MB.';
      return;
    }
    try {
      $('pgnInput').value = await file.text();
      $('importFeedback').textContent = '';
    } catch {
      $('importFeedback').textContent = 'This file could not be opened.';
    }
  };
  $('importPgn').onclick = async () => {
    $('importPgn').disabled=true;
    try {
      const records=Notation.split($('pgnInput').value);
      if(!records.length)throw Error('Enter at least one legal move.');
      const collection=$('importCollection').value.trim();
      const known=new Set(Library.list('games').map(g=>g.pgn));
      let imported=0,duplicates=0,skipped=0,first,problem;
      for (const [i,pgn] of records.entries()){
        try{
          const game = new GameSession({ pgn, mode: 'local', imported: true,collection });
          if (!game.moves.length) throw Error('Enter at least one legal move.');
          if(records.length>1&&known.has(game.pgn)){duplicates++;continue;}
          first??=game;known.add(game.pgn);const write=Library.archive(game);if(records.length>1)await write;imported++;
        }catch(err){skipped++;problem??=err.message;}
        if(i%10===9){$('importFeedback').textContent='Checked '+(i+1)+' of '+records.length;await new Promise(resolve=>setTimeout(resolve,0));}
      }
      if(!imported&&problem)throw Error(problem);
      showLibrary(true);
      $('resetLocal').click();
      $('importFeedback').textContent = records.length>1?imported+' imported · '+duplicates+' duplicates · '+skipped+' skipped. '+(problem||''):'';
      if(!skipped)$('pgnInput').value = '';
      $('pgnFile').value = '';
      if(records.length===1&&first&&tab==='games')switchTab('review', first);
    } catch (err) {
      $('importFeedback').textContent = err.message;
    }finally{$('importPgn').disabled=false;}
  };
}

const backupKeys=['preferences','size','flip','solved','drills','stats','training','collections','searches','repertoire','analysis'];
async function libraryBackup(){
  const games=Vault.list();
  const current=session.serialize();
  const reports=[];
  for(const id of new Set([current.id,...games.map(g=>g.id)])){
    const saved=await Vault.get('reports',id);
    if(saved)reports.push([id,saved]);
  }
  const settings=Object.fromEntries(backupKeys.map(k=>[k,Library.read(k,null)]));
  return {format:'quiet-knight-1',games,current,reports,settings};
}
function bindBackup(){
  const status=$('backupStatus');
  $('exportLibrary').onclick=()=>{
    const all=Vault.list();
    if(!all.length){status.textContent='Save a game first.';return;}
    downloadGame(all.map(annotated).join('\n\n'),'library');
  };
  $('backupLibrary').onclick=async()=>{
    try{
      const backup=await libraryBackup();
      const link=element('a','');
      link.href=URL.createObjectURL(new Blob([JSON.stringify(backup)],{type:'application/json'}));
      link.download='quiet-knight-'+new Date().toISOString().slice(0,10)+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      status.textContent=backup.games.length+' games and the current position included.';
    }catch(error){status.textContent=error.message;}
  };
  $('restoreLibrary').onchange=async()=>{
    const file=$('restoreLibrary').files[0];if(!file)return;
    $('restoreLibrary').value='';
    try{
      const data=JSON.parse(await file.text());
      if(data.format!=='quiet-knight-1'||!Array.isArray(data.games)||!data.settings||!data.current||!Array.isArray(data.reports))throw Error('Choose a Quiet Knight backup.');
      const fresh=[];
      let duplicates=0;
      for(const g of data.games){
        if(!g.id||typeof g.pgn!=='string')throw Error('Invalid game in backup.');
        new GameSession(g);
        const old=Vault.find(g.id);
        if(old && old.pgn===g.pgn && JSON.stringify(old.study)===JSON.stringify(g.study)){duplicates++;continue;}
        if(old){g.parentId=g.id;g.id=GameSession.newId();}
        fresh.push(g);
      }
      const current=new GameSession(data.current);
      confirmAction('Restore '+fresh.length+' games and skip '+duplicates+' duplicates? Existing games will stay. The current board, settings and progress will be replaced.',async()=>{
        try{
          if(session.pgn!==current.pgn&&session.id===current.id)session.branch();
          await Library.archive(session);
          for(const record of fresh)await Vault.save(record);
          for(const [id,report] of data.reports)if(report?.report?.rows&&report.pgn===(id===current.id?current.pgn:Vault.find(id)?.pgn))await Vault.put('reports',id,report);
          for(const k of backupKeys)if(data.settings[k]!=null)Library.write(k,data.settings[k]);else Library.remove(k);
          Library.write('current',{...current.serialize(),revision:GameSession.newId()});
          location.reload();
        }catch(error){status.textContent=error.message;}
      });
    }catch(error){status.textContent=error.message;}
  };
}
